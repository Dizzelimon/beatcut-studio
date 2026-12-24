#include <clap/clap.h>
namespace {
atomic_bool callbackRequested{},flushRequested{};
vector<clap_event_param_value_t> events;
clap_input_events_t inputs{
  nullptr, [](const clap_input_events_t*)->uint32_t{return uint32_t(events.size());},
  [](const clap_input_events_t*,uint32_t i){return (const clap_event_header_t*)&events.at(i).header;}
};
clap_output_events_t outputs{nullptr,[](const clap_output_events_t*,const clap_event_header_t*){return true;}};
clap_host_params_t hostParams{
  [](const clap_host_t*,clap_param_rescan_flags){},
  [](const clap_host_t*,clap_id,clap_param_clear_flags){},
  [](const clap_host_t*){flushRequested=true;}
};
clap_host_gui_t hostGui{
  [](const clap_host_t*){},
  [](const clap_host_t*,uint32_t w,uint32_t h){
    if(!window||!w||!h||w>=16384||h>=16384)return false;
    resize(w,h);return true;
  },
  [](const clap_host_t*){if(!window)return false;ShowWindow(window,SW_SHOW);return true;},
  [](const clap_host_t*){closing=true;return true;},
  [](const clap_host_t*,bool){closing=true;}
};
struct Timer{uint32_t period;ULONGLONG next;};
map<clap_id,Timer> timers;
clap_host_timer_support_t hostTimers{
  [](const clap_host_t*,uint32_t period,clap_id* id){
    static clap_id nextId=1;
    if(timers.size()>=128)return false;
    *id=nextId++;timers[*id]={period,GetTickCount64()+period};return true;
  },
  [](const clap_host_t*,clap_id id){return timers.erase(id)>0;}
};
clap_host_t clapHost{
  CLAP_VERSION,nullptr,"BeatCut Studio","Dizzelimon","https://github.com/Dizzelimon/beatcut-studio","7",
  [](const clap_host_t*,const char* id)->const void*{
    if(!strcmp(id,CLAP_EXT_GUI))return &hostGui;
    if(!strcmp(id,CLAP_EXT_TIMER_SUPPORT))return &hostTimers;
    return strcmp(id,CLAP_EXT_PARAMS)==0?&hostParams:nullptr;},
  [](const clap_host_t*){},[](const clap_host_t*){},[](const clap_host_t*){callbackRequested=true;}
};
}
void runClap(HMODULE lib,const fs::path& path,const string& action){
  auto entry=(const clap_plugin_entry_t*)GetProcAddress(lib,"clap_entry");
  check(entry&&clap_version_is_compatible(entry->clap_version)&&entry->init(path.u8string().c_str()),"CLAP initialization failed");
  auto factory=(const clap_plugin_factory_t*)entry->get_factory(CLAP_PLUGIN_FACTORY_ID);
  check(factory&&factory->get_plugin_count(factory),"Missing CLAP factory");
  auto desc=factory->get_plugin_descriptor(factory,0);
  auto p=factory->create_plugin(factory,&clapHost,desc->id);
  check(p&&p->init(p),"CLAP creation failed");
  auto state=(const clap_plugin_state_t*)p->get_extension(p,CLAP_EXT_STATE);
  auto data=restore("component");
  if(!data.empty()){
    struct Source{Bytes& b;size_t pos=0;} source{data};
    clap_istream_t stream{&source,[](const clap_istream_t* s,void* dest,uint64_t n)->int64_t{
      auto& src=*(Source*)s->ctx;n=min(n,src.b.size()-src.pos);
      memcpy(dest,src.b.data()+src.pos,n);src.pos+=n;return n;
    }};
    check(state&&state->load(p,&stream),"CLAP state rejected");
  }
  auto ext=(const clap_plugin_params_t*)p->get_extension(p,CLAP_EXT_PARAMS);
  map<uint32_t,clap_param_info_t> infos;
  if(ext)for(uint32_t i=0,n=min(8192u,ext->count(p));i<n;i++){
    clap_param_info_t info{};
    if(ext->get_info(p,i,&info)&&info.max_value>info.min_value)infos[info.id]=info;
  }
  auto prepare=[&](int pos){
    events.clear();
    changes(pos,[&](uint32_t id,double value){
      if(!infos.count(id))return;
      auto& info=infos.at(id);
      if(info.flags&CLAP_PARAM_IS_READONLY)return;
      clap_event_param_value_t e{};
      e.header={sizeof(e),0,CLAP_CORE_EVENT_SPACE_ID,CLAP_EVENT_PARAM_VALUE,0};
      e.param_id=id;e.cookie=info.cookie;e.note_id=e.port_index=e.channel=e.key=-1;
      e.value=info.min_value+(info.max_value-info.min_value)*value;
      if(info.flags&CLAP_PARAM_IS_STEPPED)e.value=round(e.value);
      events.push_back(e);
    });
  };
  prepare(-1);
  if(ext&&!events.empty())ext->flush(p,&inputs,&outputs);
  events.clear();
  if(action=="editor"){
    auto gui=(const clap_plugin_gui_t*)p->get_extension(p,CLAP_EXT_GUI);
    check(gui&&gui->is_api_supported(p,CLAP_WINDOW_API_WIN32,false)&&gui->create(p,CLAP_WINDOW_API_WIN32,false),"No embedded CLAP editor");
    uint32_t w,h;check(gui->get_size(p,&w,&h),"Missing editor size");openWindow(w,h);
    clap_window_t parent{};parent.api=CLAP_WINDOW_API_WIN32;parent.win32=window;
    check(gui->set_parent(p,&parent)&&gui->show(p),"CLAP editor refused to open");
    auto timer=(const clap_plugin_timer_support_t*)p->get_extension(p,CLAP_EXT_TIMER_SUPPORT);
    pump([&]{
      if(timer){
        const auto now=GetTickCount64();
        vector<clap_id> due;
        for(auto& [id,t]:timers)if(now>=t.next){t.next=now+t.period;due.push_back(id);}
        for(auto id:due)if(timers.count(id))timer->on_timer(p,id);
      }
      if(callbackRequested.exchange(false))p->on_main_thread(p);
      if(flushRequested.exchange(false)&&ext)ext->flush(p,&inputs,&outputs);
    });
    gui->hide(p);gui->destroy(p);DestroyWindow(window);
    if(ext)ext->flush(p,&inputs,&outputs);
  }
  if(action=="render"){
    auto ports=(const clap_plugin_audio_ports_t*)p->get_extension(p,CLAP_EXT_AUDIO_PORTS);
    for(bool isInput:{false,true}){
      clap_audio_port_info_t info{};
      check(ports&&ports->count(p,isInput)==1&&ports->get(p,0,isInput,&info)&&info.channel_count==2,"A stereo CLAP effect is required");
    }
    check(p->activate(p,rate,block,block)&&p->start_processing(p),"CLAP activation failed");
    auto latency=(const clap_plugin_latency_t*)p->get_extension(p,CLAP_EXT_LATENCY);
    clap_audio_buffer_t a{input,nullptr,2},b{output,nullptr,2};
    clap_process_t process{};
    process.frames_count=block;process.audio_inputs=&a;process.audio_outputs=&b;
    process.audio_inputs_count=process.audio_outputs_count=1;process.in_events=&inputs;process.out_events=&outputs;
    render(latency?latency->get(p):0,[&](int pos){
      prepare(pos);process.steady_time=pos;
      check(p->process(p,&process)!=CLAP_PROCESS_ERROR,"CLAP processing failed");
      if(callbackRequested.exchange(false))p->on_main_thread(p);
    });
    p->stop_processing(p);p->deactivate(p);
  }else{
    for(auto& [id,info]:infos){
      double v;
      if(ext->get_value(p,id,&v))param(id,info.name,(v-info.min_value)/(info.max_value-info.min_value),info.flags&CLAP_PARAM_IS_READONLY);
    }
    if(state){
      Bytes saved;
      clap_ostream_t target{&saved,[](const clap_ostream_t* s,const void* src,uint64_t n)->int64_t{
        auto& b=*(Bytes*)s->ctx;if(n>maxState-b.size())return -1;
        b.insert(b.end(),(const uint8_t*)src,(const uint8_t*)src+n);return n;
      }};
      if(state->save(p,&target))save("component",saved);
    }
  }
  p->destroy(p);entry->deinit();
}

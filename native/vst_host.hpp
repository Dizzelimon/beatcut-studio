#include <pluginterfaces/base/ibstream.h>
#include <pluginterfaces/vst/ivstaudioprocessor.h>
#include <pluginterfaces/vst/ivsteditcontroller.h>
#include <pluginterfaces/vst/ivsthostapplication.h>
#include <pluginterfaces/vst/ivstmessage.h>
#include <pluginterfaces/vst/ivstparameterchanges.h>
#include <pluginterfaces/gui/iplugview.h>

namespace vstHost {
using namespace Steinberg;
using namespace Steinberg::Vst;
// The host owns these objects throughout the lifetime of the instance.
#define OWNED(T) \
  tresult PLUGIN_API queryInterface(const TUID id,void** obj) override { \
    *obj=(!memcmp(id,T##_iid,16)||!memcmp(id,FUnknown_iid,16))?static_cast<T*>(this):nullptr; \
    return *obj?kResultOk:kNoInterface; } \
  uint32 PLUGIN_API addRef() override {return 2;} \
  uint32 PLUGIN_API release() override {return 1;}
// Some split controllers use host-provided messages to keep their views in sync.
#define REFCOUNTED(T) \
  atomic<uint32> refs{1}; \
  tresult PLUGIN_API queryInterface(const TUID id,void** obj) override { \
    *obj=(!memcmp(id,T##_iid,16)||!memcmp(id,FUnknown_iid,16))?static_cast<T*>(this):nullptr; \
    if(!*obj)return kNoInterface;addRef();return kResultOk; } \
  uint32 PLUGIN_API addRef() override {return ++refs;} \
  uint32 PLUGIN_API release() override {uint32 n=--refs;if(!n)delete this;return n;}
struct Attributes final : IAttributeList {
  REFCOUNTED(IAttributeList)
  map<string,int64> ints;
  map<string,double> numbers;
  map<string,basic_string<TChar>> strings;
  map<string,Bytes> blobs;
  tresult PLUGIN_API setInt(AttrID key,int64 v) override {ints[key]=v;return kResultOk;}
  tresult PLUGIN_API getInt(AttrID key,int64& v) override {
    if(!ints.count(key))return kResultFalse;v=ints.at(key);return kResultOk;
  }
  tresult PLUGIN_API setFloat(AttrID key,double v) override {numbers[key]=v;return kResultOk;}
  tresult PLUGIN_API getFloat(AttrID key,double& v) override {
    if(!numbers.count(key))return kResultFalse;v=numbers.at(key);return kResultOk;
  }
  tresult PLUGIN_API setString(AttrID key,const TChar* v) override {strings[key]=v;return kResultOk;}
  tresult PLUGIN_API getString(AttrID key,TChar* v,uint32 n) override {
    if(!strings.count(key)||n<sizeof(TChar))return kResultFalse;
    const auto& text=strings.at(key);
    size_t count=min(text.size(),n/sizeof(TChar)-1);
    copy_n(text.data(),count,v);v[count]=0;return kResultOk;
  }
  tresult PLUGIN_API setBinary(AttrID key,const void* v,uint32 n) override {
    if(n>maxState)return kInvalidArgument;
    auto& dst=blobs[key];dst.resize(n);if(n)memcpy(dst.data(),v,n);return kResultOk;
  }
  tresult PLUGIN_API getBinary(AttrID key,const void*& v,uint32& n) override {
    if(!blobs.count(key))return kResultFalse;
    const auto& b=blobs.at(key);v=b.data();n=uint32(b.size());return kResultOk;
  }
};
struct Message final : IMessage {
  REFCOUNTED(IMessage)
  Attributes* attrs=new Attributes;
  string name;
  ~Message(){attrs->release();}
  FIDString PLUGIN_API getMessageID() override {return name.c_str();}
  void PLUGIN_API setMessageID(FIDString id) override {name=id?id:"";}
  IAttributeList* PLUGIN_API getAttributes() override {return attrs;}
};
#undef REFCOUNTED
struct Host : IHostApplication {
  OWNED(IHostApplication)
  tresult PLUGIN_API getName(String128 name) override {memcpy(name,u"BeatCut Studio",sizeof(u"BeatCut Studio"));return kResultOk;}
  tresult PLUGIN_API createInstance(TUID cid,TUID iid,void** obj) override {
    *obj=nullptr;
    if(memcmp(cid,iid,16))return kNoInterface;
    if(!memcmp(iid,IMessage_iid,16))*obj=static_cast<IMessage*>(new Message);
    if(!memcmp(iid,IAttributeList_iid,16))*obj=static_cast<IAttributeList*>(new Attributes);
    return *obj?kResultOk:kNoInterface;
  }
};
struct Handler : IComponentHandler {
  OWNED(IComponentHandler)
  map<ParamID,double> edited;
  tresult PLUGIN_API beginEdit(ParamID) override {return kResultOk;}
  tresult PLUGIN_API performEdit(ParamID id,ParamValue v) override {edited[id]=v;return kResultOk;}
  tresult PLUGIN_API endEdit(ParamID) override {return kResultOk;}
  tresult PLUGIN_API restartComponent(int32) override {return kNotImplemented;}
};
struct Frame : IPlugFrame {
  OWNED(IPlugFrame)
  tresult PLUGIN_API resizeView(IPlugView* view,ViewRect* r) override {
    resize(r->getWidth(),r->getHeight());return view->onSize(r);
  }
};
struct Stream : IBStream {
  OWNED(IBStream)
  Bytes bytes;
  int64 pos=0;
  tresult PLUGIN_API read(void* buf,int32 n,int32* count) override {
    if(n<0)return kInvalidArgument;
    int32 got=min(n,max(0,int32(bytes.size())-int32(pos)));
    if(got)memcpy(buf,bytes.data()+pos,got);
    pos+=got;if(count)*count=got;return (got>0||n==0)?kResultOk:kResultFalse;
  }
  tresult PLUGIN_API write(void* buf,int32 n,int32* count) override {
    if(n<0||pos+n>maxState)return kInvalidArgument;
    if(pos+n>int64(bytes.size()))bytes.resize(pos+n);
    if(n)memcpy(bytes.data()+pos,buf,n);
    pos+=n;if(count)*count=n;return kResultOk;
  }
  tresult PLUGIN_API seek(int64 n,int32 mode,int64* next) override {
    int64 base=mode==kIBSeekCur?pos:mode==kIBSeekEnd?int64(bytes.size()):0;
    if(n< -base||n>maxState-base)return kInvalidArgument;
    pos=base+n;if(next)*next=pos;return kResultOk;
  }
  tresult PLUGIN_API tell(int64* n) override {*n=pos;return kResultOk;}
};
struct Queue : IParamValueQueue {
  OWNED(IParamValueQueue)
  ParamID id;double value;
  ParamID PLUGIN_API getParameterId() override {return id;}
  int32 PLUGIN_API getPointCount() override {return 1;}
  tresult PLUGIN_API getPoint(int32 index,int32& offset,ParamValue& v) override {
    offset=0;v=value;return index==0?kResultOk:kResultFalse;
  }
  tresult PLUGIN_API addPoint(int32,ParamValue v,int32& index) override {value=v;index=0;return kResultOk;}
};
struct Changes : IParameterChanges {
  OWNED(IParameterChanges)
  vector<Queue> list;
  int32 PLUGIN_API getParameterCount() override {return int32(list.size());}
  IParamValueQueue* PLUGIN_API getParameterData(int32 i) override {return unsigned(i)<list.size()?&list[i]:nullptr;}
  IParamValueQueue* PLUGIN_API addParameterData(const ParamID& id,int32& index) override {
    index=getParameterCount();list.emplace_back();list.back().id=id;return &list.back();
  }
};
#undef OWNED
void run(HMODULE lib,const string& action){
  auto init=(bool(PLUGIN_API*)())GetProcAddress(lib,"InitDll");
  auto getFactory=(IPluginFactory*(PLUGIN_API*)())GetProcAddress(lib,"GetPluginFactory");
  check(getFactory&&(!init||init()),"Invalid VST3 module");
  Host host;Handler handler;Frame frame;
  auto f=getFactory();check(f,"No VST3 factory");
  PClassInfo info{};
  IComponent* c=nullptr;
  for(int32 i=0;i<f->countClasses();i++){
    if(f->getClassInfo(i,&info)==kResultOk&&!strcmp(info.category,kVstAudioEffectClass)){
      f->createInstance(info.cid,IComponent_iid,(void**)&c);break;
    }
  }
  check(c&&c->initialize(&host)==kResultOk,"VST3 component initialization failed");
  IEditController* ctrl=nullptr;
  c->queryInterface(IEditController_iid,(void**)&ctrl);
  bool separate=!ctrl;
  IConnectionPoint *a=nullptr,*b=nullptr;
  if(separate){
    TUID id{};
    c->getControllerClassId(id);f->createInstance(id,IEditController_iid,(void**)&ctrl);
    check(ctrl&&ctrl->initialize(&host)==kResultOk,"VST3 controller initialization failed");
    c->queryInterface(IConnectionPoint_iid,(void**)&a);
    ctrl->queryInterface(IConnectionPoint_iid,(void**)&b);
    if(a&&b){a->connect(b);b->connect(a);}
  }
  ctrl->setComponentHandler(&handler);
  Stream component,controller;
  component.bytes=restore("component");controller.bytes=restore("controller");
  if(!component.bytes.empty()){
    check(c->setState(&component)==kResultOk,"VST3 state rejected");component.pos=0;
  }else if(c->getState(&component)==kResultOk)component.pos=0;
  if(!component.bytes.empty())ctrl->setComponentState(&component);
  if(!controller.bytes.empty())check(ctrl->setState(&controller)==kResultOk,"VST3 controller state rejected");
  changes(-1,[&](ParamID id,double v){ctrl->setParamNormalized(id,v);});
  if(action=="editor"){
    auto view=ctrl->createView(ViewType::kEditor);
    ViewRect r;
    check(view&&view->getSize(&r)==kResultOk,"No VST3 editor");
    openWindow(r.getWidth(),r.getHeight());view->setFrame(&frame);
    check(view->attached(window,kPlatformTypeHWND)==kResultOk,"VST3 editor refused to open");
    view->onSize(&r);pump([]{});
    view->removed();view->setFrame(nullptr);view->release();DestroyWindow(window);
  }
  if(action=="render"){
    IAudioProcessor* proc=nullptr;c->queryInterface(IAudioProcessor_iid,(void**)&proc);
    check(proc&&proc->canProcessSampleSize(kSample32)==kResultOk&&
      c->getBusCount(kAudio,kInput)==1&&c->getBusCount(kAudio,kOutput)==1,"A stereo VST3 effect is required");
    SpeakerArrangement stereo=SpeakerArr::kStereo;
    proc->setBusArrangements(&stereo,1,&stereo,1);
    for(auto dir:{kInput,kOutput}){
      BusInfo bus{};
      check(c->getBusInfo(kAudio,dir,0,bus)==kResultOk&&bus.channelCount==2,"A stereo VST3 effect is required");
      c->activateBus(kAudio,dir,0,true);
    }
    ProcessSetup setup{kRealtime,kSample32,block,rate};
    check(proc->setupProcessing(setup)==kResultOk&&c->setActive(true)==kResultOk,"VST3 activation failed");
    proc->setProcessing(true);
    AudioBusBuffers src{},dst{};src.numChannels=dst.numChannels=2;
    src.channelBuffers32=input;dst.channelBuffers32=output;
    ProcessData data;Changes events;
    data.numSamples=block;data.numInputs=data.numOutputs=1;data.inputs=&src;data.outputs=&dst;
    data.inputParameterChanges=&events;
    render(proc->getLatencySamples(),[&](int pos){
      events.list.clear();
      changes(pos,[&](ParamID id,double v){
        int32 i;auto q=events.addParameterData(id,i);q->addPoint(0,v,i);
      });
      src.silenceFlags=dst.silenceFlags=0;
      check(proc->process(data)==kResultOk,"VST3 processing failed");
    });
    proc->setProcessing(false);c->setActive(false);proc->release();
  }else{
    for(int32 i=0,n=min<int32>(8192,ctrl->getParameterCount());i<n;i++){
      ParameterInfo p{};
      if(ctrl->getParameterInfo(i,p)!=kResultOk)continue;
      char name[520]={};p.title[127]=0;
      WideCharToMultiByte(CP_UTF8,0,(wchar_t*)p.title,-1,name,sizeof(name),nullptr,nullptr);
      param(p.id,name,handler.edited.count(p.id)?handler.edited.at(p.id):ctrl->getParamNormalized(p.id),p.flags&ParameterInfo::kIsReadOnly);
    }
    Stream state,ui;
    if(c->getState(&state)==kResultOk)save("component",state.bytes);
    if(ctrl->getState(&ui)==kResultOk)save("controller",ui.bytes);
  }
  ctrl->setComponentHandler(nullptr);
  if(a&&b){a->disconnect(b);b->disconnect(a);}
  if(a)a->release();if(b)b->release();
  if(separate)ctrl->terminate();
  ctrl->release();c->terminate();c->release();f->release();
  auto finish=(bool(PLUGIN_API*)())GetProcAddress(lib,"ExitDll");
  if(finish)finish();
}
}
void runVst(HMODULE lib,const string& action){vstHost::run(lib,action);}

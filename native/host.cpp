// One request per process. No third-party module is loaded by Electron.
#include <windows.h>
#include <ole2.h>
#include <filesystem>
#include <fstream>
#include <map>
#include <atomic>
#include <functional>
#include <nlohmann/json.hpp>
using json = nlohmann::json;
using namespace std;
namespace fs = std::filesystem;
constexpr int block = 128, rate = 44100, maxState = 4*1024*1024;
json req, result = {{"params",json::array()},{"state",json::object()}};
void check(bool ok, const char* msg) { if (!ok) throw runtime_error(msg); }
using Bytes = vector<uint8_t>;
void save(const string& key, const Bytes& data) {
  string s;
  for (auto v:data) {
    constexpr char hex[]="0123456789abcdef";
    s+=hex[v>>4]; s+=hex[v&15];
  }
  if(!s.empty()) result["state"][key]=move(s);
}
Bytes restore(const string& key) {
  auto s=req.at("state").value(key,string{});
  check(s.size()%2==0 && s.size()<=2*maxState,"Invalid plug-in state size");
  Bytes b;
  auto digit=[](char c){if(c>='0'&&c<='9')return c-'0';check(c>='a'&&c<='f',"Invalid state");return c-'a'+10;};
  for(size_t i=0;i<s.size();i+=2)b.push_back(digit(s[i])*16+digit(s[i+1]));
  return b;
}
struct Setting {double value; vector<pair<int,double>> points;};
map<uint32_t,Setting> settings;
template<class Send> void changes(int frame,Send send) {
  for(auto& [id,s]:settings){
    if(frame>0 && s.points.empty())continue;
    double v=s.value;
    if(frame>=0&&!s.points.empty()){
      auto it=lower_bound(s.points.begin(),s.points.end(),make_pair(frame,-1.0));
      if(it==s.points.end())v=s.points.back().second;
      else if(it==s.points.begin())v=it->second;
      else {
        auto [start,a]=*(it-1);
        v=a+(it->second-a)*(frame-start)/(it->first-start);
      }
    }
    send(id,clamp(v,0.,1.));
  }
}
void param(uint32_t id,string name,double value,bool locked){
  if(isfinite(value))result["params"].push_back({{"id",id},{"name",name},{"value",clamp(value,0.,1.)},{"locked",locked}});
}
float in[2][block],out[2][block];
float* input[]={in[0],in[1]}, *output[]={out[0],out[1]};
template<class Process> void render(unsigned latency,Process process) {
  check(latency<rate*20,"Excessive plug-in latency");
  ifstream source("input.f32",ios::binary);
  ofstream dest("output.f32",ios::binary);
  int frames=int(fs::file_size("input.f32")/8);
  check(frames>0&&frames<=rate*600,"Invalid audio length");
  for(int pos=0;pos<frames+int(latency);pos+=block){
    float buffer[block*2]={};
    source.read((char*)buffer,sizeof(buffer));
    for(int i=0;i<block;i++)for(int c=0;c<2;c++)in[c][i]=buffer[2*i+c];
    memset(out,0,sizeof(out));
    process(pos);
    for(int i=0;i<block;i++)for(int c=0;c<2;c++){
      float x=out[c][i];check(isfinite(x),"Plug-in produced invalid audio");buffer[2*i+c]=x;
    }
    int start=max(0,int(latency)-pos),end=min(block,frames+int(latency)-pos);
    if(start<end)dest.write((char*)(buffer+2*start),8*(end-start));
  }
  check(dest.good(),"Cannot write plug-in audio");
}
HWND window;
bool closing=false;
LRESULT CALLBACK windowProc(HWND w,UINT msg,WPARAM wp,LPARAM lp) {
  if(msg==WM_CLOSE){closing=true;return 0;}
  return DefWindowProc(w,msg,wp,lp);
}
constexpr DWORD style=WS_OVERLAPPED|WS_CAPTION|WS_SYSMENU|WS_MINIMIZEBOX|WS_CLIPCHILDREN;
void resize(int width,int height) {
  check(width>0&&height>0&&width<16384&&height<16384,"Invalid editor size");
  RECT r={0,0,width,height};AdjustWindowRect(&r,style,FALSE);
  SetWindowPos(window,nullptr,0,0,r.right-r.left,r.bottom-r.top,SWP_NOMOVE|SWP_NOZORDER);
}
void openWindow(int width,int height){
  WNDCLASS wc{};wc.hInstance=GetModuleHandle(nullptr);wc.lpfnWndProc=windowProc;
  wc.lpszClassName=L"BeatCutFX";wc.hCursor=LoadCursor(nullptr,IDC_ARROW);RegisterClass(&wc);
  window=CreateWindow(wc.lpszClassName,L"BeatCut Studio · FX",style,CW_USEDEFAULT,CW_USEDEFAULT,
    640,480,nullptr,nullptr,wc.hInstance,nullptr);
  check(window,"Cannot create editor window");resize(width,height);
}
void pump(function<void()> idle) {
  // Electron hides the console via STARTUPINFO. Its first ShowWindow can inherit SW_HIDE.
  ShowWindow(window,SW_SHOW);
  if(!IsWindowVisible(window))ShowWindow(window,SW_SHOWNORMAL);
  check(IsWindowVisible(window),"The plug-in window is hidden");
  UpdateWindow(window);
  auto start=GetTickCount64();
  while(!closing){
    MSG msg;
    while(PeekMessage(&msg,nullptr,0,0,PM_REMOVE)){TranslateMessage(&msg);DispatchMessage(&msg);}
    idle();
    if(getenv("BEATCUT_CI_CLOSE_EDITOR")&&GetTickCount64()-start>1200)break;
    Sleep(12);
  }
  result["editor"]=true;
}
#include "clap_host.hpp"
#include "vst_host.hpp"
int main(){
  SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
  OleInitialize(nullptr);
  try{
    ifstream("request.json")>>req;
    for(auto& p:req.at("params")){
      Setting s{p.at("value").get<double>()};
      for(auto& point:p["points"])s.points.emplace_back(point.at(0).get<int>(),point.at(1).get<double>());
      settings[p.at("id").get<uint32_t>()]=move(s);
    }
    auto path=fs::u8path(req.at("path").get<string>());
    auto lib=LoadLibraryExW(path.c_str(),nullptr,LOAD_WITH_ALTERED_SEARCH_PATH);
    check(lib,"Unable to load Windows x64 module");
    auto action=req.at("action").get<string>();
    if(req.at("format")=="CLAP")runClap(lib,path,action);
    else runVst(lib,action);
    FreeLibrary(lib);
  }catch(const exception& e){result={{"error",e.what()}};}
  ofstream("response.json")<<result.dump(-1,' ',false,json::error_handler_t::replace);
  OleUninitialize();
}

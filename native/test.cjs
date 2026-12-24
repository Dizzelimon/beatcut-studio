const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const cwd=fs.mkdtempSync(path.resolve('fixtures/check-'));
const input=new Float32Array(44100*2).fill(.05);
fs.writeFileSync(path.join(cwd,'input.f32'),Buffer.from(input.buffer));
for(const format of ['CLAP','VST3'])try{
  const file=fs.readdirSync('fixtures',{recursive:true}).find(f=>f.endsWith('3BandEQ.'+format.toLowerCase())&&fs.statSync(path.join('fixtures',f)).isFile());
  const run=(action,params=[],state={})=>{
    const req={action,format,path:path.resolve('fixtures',file),params,state};
    fs.writeFileSync(path.join(cwd,'request.json'),JSON.stringify(req));
    const r=spawnSync(path.resolve('runtime/BeatCutHost.exe'),[],{cwd,timeout:25000,env:{...process.env,BEATCUT_CI_CLOSE_EDITOR:'1'}});
    assert.equal(r.status,0,format+' '+action+' '+r.status+' '+r.error+' '+r.stderr);
    const res=JSON.parse(fs.readFileSync(path.join(cwd,'response.json')));
    assert(!res.error,res.error);
    return res;
  };
  const initial=run('inspect');
  console.log(format,initial.params,Object.keys(initial.state));
  const low=initial.params.find(p=>/low/i.test(p.name)&&!p.locked);
  assert(low);
  const edit=run('editor',[{...low,value:.2}],initial.state);
  console.log('Editor',edit.editor,edit.params[0]);
  assert(edit.editor);
  assert(Math.abs(edit.params.find(p=>p.id===low.id).value-.2)<.01);
  run('render',[{...low,points:[[0,.1],[44099,.8]]}],edit.state);
  const bytes=fs.readFileSync(path.join(cwd,'output.f32'));
  assert.equal(bytes.length,input.byteLength);
  const a=bytes.readFloatLE(1024*8),b=bytes.readFloatLE(42000*8);
  console.log(format,'automation',a,b);
  assert(Math.abs(b-a)>.005);
}catch(err){console.error(format,err);process.exitCode=1;}

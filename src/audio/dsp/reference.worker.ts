import {inspectPCM} from './Reference';
self.onmessage=({data:{left,right,sr}})=>{
  try{self.postMessage({report:inspectPCM(left,right,sr)});}
  catch(error){self.postMessage({error:String(error)});}
};

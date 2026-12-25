import { masterChannels, type Analysis, type MasterReport, type Profile } from './Mastering';

export interface MasterRequest {
  channels: Float32Array[];
  sampleRate: number;
  profile: Profile;
  cached?: Analysis;
}
export interface MasterResult {
  channels: Float32Array[];
  report: MasterReport;
}

self.onmessage = ({ data }: MessageEvent<MasterRequest>) => {
  const { channels, sampleRate, profile, cached } = data;
  const report = masterChannels(channels, sampleRate, profile, cached);
  const result: MasterResult = { channels, report };
  self.postMessage(result, { transfer: channels.map(c => c.buffer) });
};

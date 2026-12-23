import { useProjectStore as projects } from '@store/useProjectStore';
import type { Request } from '../shared/playground';
import { approve, room } from './session';
import { createNewProject, openProjectFromDisk, saveCurrentProject, duplicateCurrentProject, saveVersion, openVersionCopy } from '../services/projectService';

export async function projectVersions(offset = 0) {
  const { project, session } = projects.getState();
  const { versions } = await window.bcut.versions.list();
  if (projects.getState().session !== session) throw Error('Project changed');
  const rows = versions.filter(v => v.projectId === project.id);
  return { total: rows.length, items: rows.slice(offset, offset + 50) };
}

export async function projectAction(r: Request, signal: AbortSignal, revision: () => number) {
  if (room.getState().busy) throw Error('Студия занята');
  if (r.args.revision !== revision()) throw Error('Project revision changed; call project');
  const { project: p } = projects.getState();
  room.setState({ busy: r.client + ' · ' + r.name });
  const session = projects.getState().session;
  try {
    await approve(r, p, p, signal);
    signal.throwIfAborted();
    if (r.args.revision !== revision()) throw Error('Project revision changed; call project');
    let success: boolean;
    switch (r.name) {
      case 'new_project':
        success = await createNewProject(signal);
        if (success && typeof r.args.name === 'string' && r.args.name.trim()) projects.getState().setProjectName(r.args.name);
        break;
      case 'open_project': success = await openProjectFromDisk(signal); break;
      case 'save_project': success = await saveCurrentProject(false); break;
      case 'save_project_as': success = await saveCurrentProject(true); break;
      case 'duplicate_project': success = await duplicateCurrentProject(r.args.name as string | undefined, signal); break;
      case 'project_backup': {
        const version = await saveVersion(p, 'manual', String(r.args.name || 'MCP backup'), r.client);
        return { version, revision: revision() };
      }
      case 'restore_version': {
        const { versions } = await window.bcut.versions.list();
        if (!versions.some(v => v.projectId === p.id && v.id === r.args.versionId))
          throw Error('Version does not belong to the current project');
        signal.throwIfAborted();
        if (r.args.revision !== revision()) throw Error('Project revision changed');
        await saveVersion(p, 'manual', 'Before restoring version', r.client);
        signal.throwIfAborted();
        if (r.args.revision !== revision()) throw Error('Project revision changed');
        success = await openVersionCopy(String(r.args.versionId), signal);
        break;
      }
      case 'authorize_audio_folder': {
        success = await window.bcut.studio.audioFolder(r.client);
        if (signal.aborted || projects.getState().session !== session) {
          await window.bcut.studio.revokeAudioFolders();
          throw Error('Audio grant cancelled');
        }
        break;
      }
      default: throw Error('Unknown project action');
    }
    if (!success) throw Error('Action cancelled or failed');
    const { project } = projects.getState();
    return { success: true, revision: revision(), projectId: project.id, name: project.name };
  } finally {
    if (projects.getState().session === session) room.setState({ busy: undefined });
  }
}

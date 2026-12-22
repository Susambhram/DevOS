import {
  Camera,
  FileArchive,
  FileCode2,
  FileText,
  FolderGit2,
  Image as ImageIcon,
  Paperclip,
  X,
} from 'lucide-react';
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { GatewayAttachmentInput, ProjectSummary, ReferenceAttachment } from '../../shared/types.ts';
import { apiRequest } from '../lib/api.ts';

interface ReferencePickerProps {
  attachments: ReferenceAttachment[];
  onChange: (next: ReferenceAttachment[]) => void;
  onProjectImported?: (project: ProjectSummary) => Promise<void> | void;
  compact?: boolean;
}

export function toGatewayAttachments(refs: ReferenceAttachment[]): GatewayAttachmentInput[] {
  const out: GatewayAttachmentInput[] = [];
  for (const ref of refs) {
    if (ref.kind === 'image' && ref.dataBase64) {
      out.push({ name: ref.name, mimeType: ref.mimeType, kind: 'image', dataBase64: ref.dataBase64 });
    } else if (ref.kind === 'pdf' && ref.dataBase64) {
      out.push({ name: ref.name, mimeType: 'application/pdf', kind: 'pdf', dataBase64: ref.dataBase64 });
    } else if (ref.textContent && ref.textContent.trim()) {
      out.push({ name: ref.name, mimeType: ref.mimeType, kind: 'text', textContent: ref.textContent });
    }
  }
  return out;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export async function processUploadedFile(
  file: File,
  source: 'upload' | 'camera' = 'upload',
  importZipAsProject = false,
): Promise<{ attachment: ReferenceAttachment; project?: ProjectSummary }> {
  if (file.size > 10 * 1024 * 1024) {
    throw new Error(`${file.name} exceeds the 10 MB limit.`);
  }
  const lower = file.name.toLowerCase();

  if (file.type === 'application/zip' || file.type === 'application/x-zip-compressed' || lower.endsWith('.zip')) {
    const dataBase64 = await fileToBase64(file);
    return apiRequest<{ attachment: ReferenceAttachment; project?: ProjectSummary }>(
      '/api/references/extract-zip',
      {
        method: 'POST',
        body: JSON.stringify({ name: file.name, dataBase64, importAsProject: importZipAsProject }),
      },
    );
  }

  if (file.type.startsWith('image/')) {
    const dataUrl = await fileToDataUrl(file);
    const comma = dataUrl.indexOf(',');
    const dataBase64 = comma >= 0 ? dataUrl.slice(comma + 1) : '';
    return {
      attachment: {
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name || 'photo.jpg',
        kind: 'image',
        mimeType: file.type || 'image/jpeg',
        size: file.size,
        source,
        dataBase64,
        previewUrl: dataUrl,
      },
    };
  }

  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
    const dataBase64 = await fileToBase64(file);
    return {
      attachment: {
        id: `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        kind: 'pdf',
        mimeType: 'application/pdf',
        size: file.size,
        source,
        dataBase64,
      },
    };
  }

  const text = await file.text();
  return {
    attachment: {
      id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      kind: 'text',
      mimeType: file.type || 'text/plain',
      size: file.size,
      source,
      textContent: text.slice(0, 100_000),
    },
  };
}

export function ReferencePicker({ attachments, onChange, onProjectImported }: ReferencePickerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraFallbackRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState<ReferenceAttachment | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [capturedUrl, setCapturedUrl] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [githubOpen, setGithubOpen] = useState(false);
  const [repoUrl, setRepoUrl] = useState('');
  const [githubAsProject, setGithubAsProject] = useState(false);
  const [githubBusy, setGithubBusy] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => stopCameraStream();
  }, [stopCameraStream]);

  const handleOpenCamera = async () => {
    setError(null);
    setCameraError(null);
    setCapturedUrl(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      cameraFallbackRef.current?.click();
      return;
    }
    setCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      stopCameraStream();
      setCameraError('Camera access was blocked or unavailable. You can upload a photo directly instead.');
    }
  };

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setCapturedUrl(canvas.toDataURL('image/jpeg', 0.85));
  };

  const handleAttachCapturedPhoto = () => {
    if (!capturedUrl) return;
    const comma = capturedUrl.indexOf(',');
    const dataBase64 = comma >= 0 ? capturedUrl.slice(comma + 1) : '';
    const estBytes = Math.round((dataBase64.length * 3) / 4);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    onChange([
      ...attachments,
      {
        id: `cam-${Date.now()}`,
        name: `photo-${stamp}.jpg`,
        kind: 'image',
        mimeType: 'image/jpeg',
        size: estBytes,
        source: 'camera',
        dataBase64,
        previewUrl: capturedUrl,
      },
    ]);
    stopCameraStream();
    setCameraOpen(false);
    setCapturedUrl(null);
  };

  const handleFilesSelected = async (e: ChangeEvent<HTMLInputElement>, source: 'upload' | 'camera' = 'upload') => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setError(null);
    setBusyMessage(`Reading ${files.length} file${files.length > 1 ? 's' : ''}...`);
    try {
      const added: ReferenceAttachment[] = [];
      for (const file of files) {
        const res = await processUploadedFile(file, source);
        added.push(res.attachment);
        if (res.project && onProjectImported) {
          await onProjectImported(res.project);
        }
      }
      onChange([...attachments, ...added].slice(0, 10));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to process selected file.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleGithubImport = async () => {
    const trimmed = repoUrl.trim();
    if (!trimmed) return;
    setGithubBusy(true);
    setGithubError(null);
    try {
      const res = await apiRequest<{ attachment: ReferenceAttachment; project?: ProjectSummary }>(
        '/api/references/import-github',
        {
          method: 'POST',
          body: JSON.stringify({ repoUrl: trimmed, importAsProject: githubAsProject }),
        },
      );
      onChange([...attachments, res.attachment].slice(0, 10));
      if (res.project && onProjectImported) {
        await onProjectImported(res.project);
      }
      setRepoUrl('');
      setGithubOpen(false);
    } catch (err) {
      setGithubError(err instanceof Error ? err.message : 'Failed to import GitHub repository.');
    } finally {
      setGithubBusy(false);
    }
  };

  const renderIcon = (kind: ReferenceAttachment['kind']) => {
    if (kind === 'image') return <ImageIcon className="h-3.5 w-3.5 text-[#60A5FA]" />;
    if (kind === 'zip') return <FileArchive className="h-3.5 w-3.5 text-[#F59E0B]" />;
    if (kind === 'github') return <FolderGit2 className="h-3.5 w-3.5 text-[#A78BFA]" />;
    if (kind === 'pdf') return <FileText className="h-3.5 w-3.5 text-[#F87171]" />;
    return <FileCode2 className="h-3.5 w-3.5 text-[#98A2B3]" />;
  };

  return (
    <div className="space-y-2">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={(e) => void handleFilesSelected(e, 'upload')}
        className="hidden"
        accept="*/*"
      />
      <input
        ref={cameraFallbackRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handleFilesSelected(e, 'camera')}
        className="hidden"
      />

      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="group flex max-w-full items-center gap-1.5 rounded-lg border border-[#262D3B] bg-[#0B0D11] px-2 py-1 text-[11px] text-[#CBD2DF]"
            >
              <button
                type="button"
                onClick={() => setInspecting(att)}
                className="flex min-w-0 items-center gap-1.5 text-left hover:text-white"
                title="Preview attached reference"
              >
                {att.previewUrl ? (
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    className="h-5 w-5 rounded object-cover border border-[#262D3B] shrink-0"
                  />
                ) : (
                  renderIcon(att.kind)
                )}
                <span className="max-w-[140px] truncate font-mono">{att.name}</span>
                <span className="shrink-0 text-[10px] text-[#667085] tabular-nums">{formatBytes(att.size)}</span>
              </button>
              <button
                type="button"
                onClick={() => onChange(attachments.filter((item) => item.id !== att.id))}
                className="rounded p-0.5 text-[#667085] hover:bg-[#1E2430] hover:text-white"
                aria-label={`Remove ${att.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1 text-[11px]">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1 rounded-md border border-[#232A38] bg-[#0E1116] px-2 py-1 text-[#CBD2DF] hover:border-[#3A465E] hover:text-white transition-colors whitespace-nowrap"
          title="Upload documents, code, PDFs, images, or ZIP archives"
        >
          <Paperclip className="h-3 w-3" />
          <span>File / ZIP</span>
        </button>

        <button
          type="button"
          onClick={() => void handleOpenCamera()}
          className="inline-flex items-center gap-1 rounded-md border border-[#232A38] bg-[#0E1116] px-2 py-1 text-[#CBD2DF] hover:border-[#3A465E] hover:text-white transition-colors whitespace-nowrap"
          title="Take a photo with your camera"
        >
          <Camera className="h-3 w-3" />
          <span>Photo</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setGithubError(null);
            setGithubOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-md border border-[#232A38] bg-[#0E1116] px-2 py-1 text-[#CBD2DF] hover:border-[#3A465E] hover:text-white transition-colors whitespace-nowrap"
          title="Import a GitHub repository as a reference or workspace"
        >
          <FolderGit2 className="h-3 w-3" />
          <span>GitHub</span>
        </button>

        {busyMessage && <span className="ml-1 text-[11px] text-[#60A5FA]">{busyMessage}</span>}
      </div>

      {error && <p className="text-[11px] text-[#FCA5A5]">{error}</p>}

      {inspecting && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-[#1E2430] bg-[#0F1218] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#1E2430] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-[#E6EAF2]">
                {renderIcon(inspecting.kind)}
                <span className="truncate font-mono">{inspecting.name}</span>
                <span className="shrink-0 text-[11px] text-[#667085] tabular-nums">{formatBytes(inspecting.size)}</span>
              </div>
              <button
                type="button"
                onClick={() => setInspecting(null)}
                className="rounded p-1 text-[#98A2B3] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {inspecting.previewUrl ? (
                <img
                  src={inspecting.previewUrl}
                  alt={inspecting.name}
                  className="mx-auto max-h-[60vh] rounded-lg border border-[#1E2430] object-contain"
                />
              ) : inspecting.kind === 'pdf' ? (
                <p className="text-xs text-[#CBD2DF]">
                  PDF attached ({formatBytes(inspecting.size)}). It will be sent natively to multimodal models (such as Gemini) when you run your prompt.
                </p>
              ) : null}
              {inspecting.fileList && inspecting.fileList.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[#98A2B3]">
                    Indexed files ({inspecting.fileList.length})
                  </div>
                  <div className="max-h-36 overflow-y-auto rounded border border-[#1E2430] bg-[#0B0D11] p-2 font-mono text-[11px] text-[#CBD2DF]">
                    {inspecting.fileList.map((f) => (
                      <div key={f} className="truncate">{f}</div>
                    ))}
                  </div>
                </div>
              )}
              {inspecting.textContent && (
                <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded border border-[#1E2430] bg-[#0B0D11] p-3 font-mono text-[11px] text-[#CBD2DF]">
                  {inspecting.textContent.slice(0, 16000)}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}

      {cameraOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-[#1E2430] bg-[#0F1218] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#1E2430] px-4 py-3">
              <h2 className="text-sm font-semibold text-[#E6EAF2]">Take Photo Reference</h2>
              <button
                type="button"
                onClick={() => {
                  stopCameraStream();
                  setCameraOpen(false);
                }}
                className="text-[#98A2B3] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {cameraError ? (
                <div className="rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-4 text-xs text-[#FCD34D] space-y-3">
                  <p>{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      stopCameraStream();
                      setCameraOpen(false);
                      cameraFallbackRef.current?.click();
                    }}
                    className="rounded bg-[#3B82F6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
                  >
                    Upload Photo Instead
                  </button>
                </div>
              ) : capturedUrl ? (
                <img src={capturedUrl} alt="Captured reference" className="w-full rounded-lg border border-[#1E2430]" />
              ) : (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="aspect-video w-full rounded-lg border border-[#1E2430] bg-black object-cover"
                />
              )}
              {!cameraError && (
                <div className="flex justify-end gap-2">
                  {capturedUrl ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setCapturedUrl(null)}
                        className="rounded border border-[#262D3B] px-3 py-1.5 text-xs text-[#CBD2DF] hover:bg-[#191F2B]"
                      >
                        Retake
                      </button>
                      <button
                        type="button"
                        onClick={handleAttachCapturedPhoto}
                        className="rounded bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
                      >
                        Attach Photo
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCapturePhoto}
                      className="rounded bg-[#3B82F6] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB]"
                    >
                      Capture
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {githubOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#1E2430] bg-[#0F1218] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#1E2430] px-4 py-3">
              <h2 className="text-sm font-semibold text-[#E6EAF2]">Import GitHub Repository</h2>
              <button type="button" onClick={() => setGithubOpen(false)} className="text-[#98A2B3] hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 p-4">
              <div className="space-y-1">
                <label className="block text-xs text-[#98A2B3]">Repository URL or owner/repo</label>
                <input
                  type="text"
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/owner/repo"
                  className="w-full rounded border border-[#262D3B] bg-[#0B0D11] px-3 py-2 font-mono text-xs text-[#E6EAF2] focus:border-[#3B82F6] focus:outline-none"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-[#CBD2DF]">
                <input
                  type="checkbox"
                  checked={githubAsProject}
                  onChange={(e) => setGithubAsProject(e.target.checked)}
                  className="rounded border-[#262D3B] bg-[#0B0D11]"
                />
                <span>Also import files as a new DevOS workspace project</span>
              </label>
              <p className="text-[11px] text-[#667085]">
                Public repos work immediately. For private repos, add a token in Tools → GitHub Sync.
              </p>
              {githubError && <p className="text-xs text-[#FCA5A5]">{githubError}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#1E2430] px-4 py-3">
              <button
                type="button"
                onClick={() => setGithubOpen(false)}
                className="rounded border border-[#262D3B] px-3 py-1.5 text-xs text-[#CBD2DF] hover:bg-[#191F2B]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleGithubImport()}
                disabled={githubBusy || !repoUrl.trim()}
                className="rounded bg-[#3B82F6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#2563EB] disabled:opacity-50"
              >
                {githubBusy ? 'Importing...' : 'Import Repo'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

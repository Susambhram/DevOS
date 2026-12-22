export type DevOSView =
  | 'builder'
  | 'prompt'
  | 'ide'
  | 'agents'
  | 'gateway'
  | 'dependencies'
  | 'runtime'
  | 'approvals'
  | 'github'
  | 'deployments'
  | 'companion'
  | 'tracker';

export type ProviderId =
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'cerebras'
  | 'mistral'
  | 'nvidia'
  | 'huggingface'
  | 'freellmapi'
  | 'openai'
  | 'anthropic'
  | 'ollama'
  | 'custom';

export type TaskRouteType =
  | 'code_generation'
  | 'architecture'
  | 'debugging'
  | 'explanation'
  | 'dependency_analysis'
  | 'devops';

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  template: 'node-express-ts' | 'react-vite' | 'python-cli' | 'blank';
  rootPath: string;
  runtime: 'node' | 'python' | 'static';
  entryPoint: string;
  createdAt: string;
  updatedAt: string;
  gitInitialized: boolean;
  githubRepo?: string;
  protectedFiles: string[];
}

export interface FileNode {
  name: string;
  path: string; // relative to project root
  type: 'file' | 'directory';
  size?: number;
  children?: FileNode[];
}

export interface FileContentResult {
  path: string;
  content: string;
  language: string;
  size: number;
  isProtected: boolean;
}

export interface ProviderConfig {
  id: string;
  providerType: ProviderId;
  name: string;
  baseUrl?: string;
  enabled: boolean;
  keySource: 'env' | 'session_vault' | 'none' | 'companion';
  hasCredentials: boolean;
  envVarName?: string;
  status: 'connected' | 'unconfigured' | 'error' | 'companion_required';
  lastError?: string;
  lastCheckedAt?: string;
  notes?: string;
}

export interface ModelEntry {
  id: string;
  providerId: string;
  providerType: ProviderId;
  modelName: string;
  displayName: string;
  enabled: boolean;
  contextWindow?: number;
  capabilities: string[];
  tier?: 'standard' | 'paid_required' | 'local';
  isDiscovered: boolean;
  lastLatencyMs?: number;
}

export interface RoutingPolicy {
  taskType: TaskRouteType;
  label: string;
  primaryModelId: string;
  fallbackModelIds: string[];
}

export type ReferenceAttachmentKind = 'image' | 'pdf' | 'text' | 'zip' | 'github' | 'drive' | 'binary';

export interface ReferenceAttachment {
  id: string;
  name: string;
  kind: ReferenceAttachmentKind;
  mimeType: string;
  size: number;
  source: 'upload' | 'camera' | 'github' | 'drive';
  dataBase64?: string;
  textContent?: string;
  fileList?: string[];
  previewUrl?: string;
  importedProjectId?: string;
}

export interface GatewayAttachmentInput {
  name: string;
  mimeType: string;
  kind: 'image' | 'pdf' | 'text';
  dataBase64?: string;
  textContent?: string;
}

export interface GatewayCompletionRequest {
  taskType: TaskRouteType;
  prompt: string;
  systemInstruction?: string;
  modelIdOverride?: string;
  jsonSchema?: Record<string, unknown>;
  attachments?: GatewayAttachmentInput[];
}

export interface GatewayCompletionResponse {
  text: string;
  modelUsed: string;
  providerUsed: string;
  fallbackUsed: boolean;
  latencyMs: number;
  attempts: Array<{ modelId: string; providerType: ProviderId; status: 'ok' | 'error'; error?: string }>;
}

export type AgentRole =
  | 'architect'
  | 'coder'
  | 'debugger'
  | 'dependency'
  | 'devops';

export interface ProposedFileChange {
  path: string;
  action: 'create' | 'modify' | 'delete';
  content: string;
  reason: string;
  requiresApproval: boolean;
  applied?: boolean;
}

export interface AgentTaskRun {
  id: string;
  projectId: string;
  agentRole: AgentRole;
  prompt: string;
  modelUsed?: string;
  providerUsed?: string;
  status: 'running' | 'completed' | 'failed';
  summary: string;
  planSteps: string[];
  proposedChanges: ProposedFileChange[];
  proposedCommands: Array<{ command: string; args: string[]; reason: string; risk: ApprovalRisk }>;
  error?: string;
  latencyMs?: number;
  createdAt: string;
  completedAt?: string;
}

export type ApprovalRisk = 'low' | 'medium' | 'high';
export type ApprovalCategory =
  | 'dependency_install'
  | 'command_execution'
  | 'protected_file_write'
  | 'file_delete'
  | 'github_push'
  | 'deployment';

export interface ApprovalRequest {
  id: string;
  projectId: string;
  category: ApprovalCategory;
  risk: ApprovalRisk;
  title: string;
  description: string;
  commandPreview?: string;
  filePath?: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected' | 'executed' | 'failed';
  executionOutput?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface SystemRuntimeInfo {
  name: string;
  binary: string;
  installed: boolean;
  version?: string;
  error?: string;
}

export interface DependencyItem {
  name: string;
  versionSpec: string;
  section: 'dependencies' | 'devDependencies' | 'python';
  installed: boolean;
  installedVersion?: string;
}

export interface ProjectDependencyReport {
  projectId: string;
  manager: 'npm' | 'pip' | 'none';
  manifestPath?: string;
  items: DependencyItem[];
  missingCount: number;
  hasNodeModules: boolean;
  checkedAt: string;
}

export interface RuntimeProcessInfo {
  id: string;
  projectId: string;
  label: string;
  command: string;
  args: string[];
  pid?: number;
  status: 'starting' | 'running' | 'stopped' | 'failed';
  exitCode?: number | null;
  startedAt: string;
  stoppedAt?: string;
  detectedPort?: number;
  previewUrl?: string;
  logs: Array<{ ts: string; stream: 'stdout' | 'stderr' | 'system'; text: string }>;
}

export interface GitStatusReport {
  projectId: string;
  gitAvailable: boolean;
  initialized: boolean;
  branch?: string;
  clean?: boolean;
  changedFiles: Array<{ status: string; path: string }>;
  recentCommits: Array<{ hash: string; author: string; date: string; message: string }>;
  remoteConfigured: boolean;
  remoteUrl?: string;
  githubTokenConfigured: boolean;
  error?: string;
}

export type DeploymentProviderId = 'vercel' | 'netlify' | 'render' | 'cloud-run';

export interface DeploymentAdapterStatus {
  id: DeploymentProviderId;
  name: string;
  description: string;
  envVarName: string;
  configured: boolean;
  apiReachable: boolean;
  supportedRuntimes: string[];
  requiredFiles: string[];
  limitations: string[];
  lastCheckMessage?: string;
}

export interface DeploymentRecord {
  id: string;
  projectId: string;
  providerId: DeploymentProviderId;
  status: 'blocked_credentials' | 'preflight_passed' | 'preflight_failed' | 'deploying' | 'deployed' | 'failed';
  targetUrl?: string;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  message: string;
  createdAt: string;
}

export interface CompanionPairingState {
  paired: boolean;
  pairingCode: string;
  pairingExpiresAt: string;
  lastHeartbeatAt?: string;
  hostPlatform?: string;
  allowedDirectories: string[];
  capabilities: string[];
  detectedRuntimes: SystemRuntimeInfo[];
}

export interface ImplementationPhaseItem {
  id: string;
  title: string;
  status: 'completed' | 'partial' | 'pending';
  verification: string;
  notes?: string;
}

export interface ImplementationPhase {
  phase: number;
  title: string;
  status: 'completed' | 'partial' | 'pending';
  summary: string;
  items: ImplementationPhaseItem[];
}

export interface ImplementationReport {
  currentPhase: number;
  updatedAt: string;
  environment: {
    platform: string;
    nodeVersion: string;
    hasGeminiEnvKey: boolean;
    hasGithubToken: boolean;
    hasVercelToken: boolean;
    hasNetlifyToken: boolean;
    hasRenderToken: boolean;
    companionConnected: boolean;
  };
  limitations: string[];
  requiredCredentials: Array<{ name: string; purpose: string; configured: boolean }>;
  phases: ImplementationPhase[];
  lastTestResults: Array<{ name: string; passed: boolean; detail: string; ranAt: string }>;
}

export interface AuditEntry {
  id: string;
  ts: string;
  action: string;
  actor: 'user' | 'agent' | 'system';
  target: string;
  outcome: 'success' | 'blocked' | 'failed';
  detail?: string;
}

export interface VerificationCheck {
  id: string;
  category: 'syntax' | 'json' | 'html' | 'assets' | 'test';
  target: string;
  passed: boolean;
  detail: string;
}

export interface AppBuildResult {
  project: ProjectSummary;
  modelUsed: string;
  providerUsed: string;
  fallbackUsed?: boolean;
  attempts?: Array<{ modelId: string; providerType: ProviderId; status: 'ok' | 'error'; error?: string }>;
  summary: string;
  filesCreated: string[];
  repairAttempts: number;
  checks: VerificationCheck[];
  allPassed: boolean;
  mode?: 'create' | 'edit';
  referenceNames?: string[];
  builtAt: string;
}

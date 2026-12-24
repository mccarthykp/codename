export type BuiltInRole = 'operations' | 'finance' | 'admin'
export type Role = BuiltInRole | `custom-${string}`
export const modelPermissions = ['codenameModel', 'workspaceModel'] as const
export type ModelPermission = typeof modelPermissions[number]
export const peopleViews = [
  { path: 'org-chart', title: 'Org chart', permission: 'people.org-chart.read' },
  { path: 'onboarding', title: 'Onboarding', permission: 'people.onboarding.read' },
  { path: 'hiring', title: 'Hiring', permission: 'people.hiring.read' },
  { path: 'time-tracking', title: 'Time tracking', permission: 'people.time-tracking.read' },
  { path: 'employees', title: 'Employees', permission: 'people.employees.read' },
] as const
export type PeopleView = typeof peopleViews[number]
export const peoplePermissions = peopleViews.flatMap(view => view.path === 'org-chart'
  ? [view.permission, 'people.org-chart.edit' as const] : [view.permission])
export type Permission = ModelPermission | typeof peoplePermissions[number] | 'agent.modules.draft' | 'request' | 'fulfill' | 'review' | 'finance' | 'funding' | 'admin'
export type OrderStatus = 'pending' | 'approved' | 'declined' | 'issued' | 'shipped' | 'received'

export interface RoleDefinition {
  id: Role
  name: string
  permissions: Permission[]
}

export interface User {
  id: string
  name: string
  email?: string
  phone?: string
  photo?: string
  // Demo override until HR supplies the user’s clock state. An open session defaults to clocked in.
  clockedIn?: boolean
  role: Role
  title: string
}

// Only placement and reporting relationships belong to the workspace chart.
// x and y are the center in canvas coordinates, independent of pan and zoom.
export interface OrgChartNode {
  userId: string
  x: number
  y: number
  parentId?: string
}

export interface Material {
  id: string
  sku: string
  name: string
  grade: string
  form: string
  spec: string
  unit: 'lb'
}

export interface Supplier {
  id: string
  name: string
  location: string
  website: string
}

export interface Quote {
  id: string
  materialId: string
  supplierId: string
  unitCents: number
  minQty: number
  leadDays: number
  terms: string
}

export interface OrderEvent {
  status: OrderStatus
  actorId: string
  at: string
  note?: string
}

export interface Order {
  id: string
  requestNumber?: string
  poId?: string
  materialId: string
  supplierId: string
  quantity: number
  unitCents: number
  leadDays: number
  terms: string
  requestedBy: string
  createdAt: string
  note: string
  status: OrderStatus
  history: OrderEvent[]
}

export const relayFileLimits = {count:8, bytes:20 * 1024 * 1024} as const

export type Reactions = Record<string, string[]>

export type SkillEvent = {name:string; sourceId:string} & (
  | {action:'suggest'; candidateId:string}
  | {action:'promote'; workspaceId:string; workspaceName:string}
  | {action:'decline'}
)

export type NoticeTarget =
  | { kind: 'review' | 'order'; orderId: string }
  | { kind: 'financing'; financingId: string }
  | { kind: 'profile' }
  | { kind: 'skills'; senderId?: string; skill?: SkillEvent }
  | { kind: 'chat'; senderId: string; sequence?: number; edited?: boolean; deleted?: boolean; attachments?: string[]; replyTo?: string; reactions?: Reactions
      groupId?: string; participants?: string[]; groupName?: string; left?: boolean; createdGroup?: boolean; addedId?: string; readBy?: string[] }

export type Notice = NoticeTarget & {
  id: string
  userId: string
  message: string
  createdAt: string
  read: boolean
}

export type SkillNotice = Extract<Notice,{kind:'skills'}>

export interface FinancingRequest {
  id: string
  requestNumber?: string
  lenderId: string
  amountCents: number
  purpose: string
  requestedBy: string
  createdAt: string
  status: 'requested'
}

export interface Delegation {
  id: string
  revision: number
  permissions: Permission[]
  grantedBy: string
  userId: string
  startsAt: number
  expiresAt: number
}

export const modelProviders = {openai: 'OpenAI', anthropic: 'Anthropic'} as const
export type ModelProvider = keyof typeof modelProviders
export const effortLevels = ['low', 'medium', 'high'] as const
export type EffortLevel = typeof effortLevels[number]

export type ProviderConfig = {enabled:boolean; models:string[]; roles:Record<string, string[]>}
export type SeatLimit = {allowanceMicroUsd:number | null; topUpMicroUsd:number; paused:boolean}
export type WorkspaceModel = {
  revision:number
  enabled:boolean
  providers:Partial<Record<ModelProvider, ProviderConfig>>
  effortLevels:EffortLevel[]
  defaultMicroUsd:number
  workspaceMicroUsd:number
  overrides:Record<string, SeatLimit & {period:string}>
}

// Profiles created before skill timestamps may have undated entries.
export type WorkspaceSkill = Readonly<{
  id: string; name: string; description: string; createdAt?: string; sourceId?: string
  // Older promotions only recorded the personal source ID.
  submittedBy?: string; submittedName?: string; revision?: number
}>

export interface AgentSkill {
  id: string
  userId: string
  name: string
  instructions: string
  createdAt?: string
}

export interface SkillCandidate {
  id: string
  sourceId: string
  submittedBy?: string
  submittedName?: string
  name: string
  instructions: string
  createdAt?: string
  enabledFor: string[]
  revision: number
}

// A decision freezes the reviewed copy. Later workspace edits affect only the live skill.
export type SkillSubmission = Readonly<Pick<SkillCandidate, 'id' | 'sourceId' | 'submittedBy' | 'submittedName' | 'name' | 'createdAt'> & {
  description: string
  decision: 'promoted' | 'declined'
  decidedAt?: string
}>

export const skillLimits = {name: 80, instructions: 12000} as const

export interface AgentMessage {
  role: 'user' | 'agent'
  text: string
  sentAt?: string
  skills?: {offset: number; name: string}[]
  attachments?: string[]
}

export interface AgentChat {
  // History created before the model picker belongs to the codename model.
  permission?: ModelPermission
  id: string
  userId: string
  title: string
  messages: AgentMessage[]
}

export const workspaceAccents = ['Neutral', 'Indigo', 'Blue', 'Teal', 'Emerald', 'Amber', 'Coral', 'Rose', 'Violet'] as const
export type HexColor = `#${string}`
export type WorkspaceAccent = typeof workspaceAccents[number] | HexColor

// This tab's authenticated model grants are never part of demo JSON. A hosted
// session starts at null (no access) until the same-origin lookup succeeds.
export const modelSession = Symbol('modelSession')
export interface ModelSession {
  userId: string
  codenameModel: boolean
  workspaceModel: boolean
  menu: {models: string[]; effortLevels: EffortLevel[]} | null
}

export interface DemoState {
  [modelSession]?: ModelSession | null
  accent: WorkspaceAccent
  // Older snapshots could preselect both models for employees.
  explicitModelGrants: true
  workspaceModel: WorkspaceModel | null
  agentModelChoices: Partial<Record<string, string>>
  agentEffortChoices: Partial<Record<string, EffortLevel>>
  skills: AgentSkill[]
  workspaceSkills?: readonly WorkspaceSkill[]
  skillCandidates?: SkillCandidate[]
  skillSubmissions?: readonly SkillSubmission[]
  agentChats: AgentChat[]
  delegation?: Delegation
  version: 5
  users: User[]
  orgChart?: readonly OrgChartNode[]
  defaultRoles: RoleDefinition[]
  customRoles: RoleDefinition[]
  orders: Order[]
  preferred: string[]
  // An empty grant list is still a member. Removing the entry revokes membership.
  grants: Partial<Record<string, Permission[]>>
  notifications: Notice[]
  leftChats?: Partial<Record<string, Extract<Notice, {kind:'chat'}>[]>>
  financing: FinancingRequest[]
}
export type State = DemoState

export type OrgChartCommand =
  | { type: 'placeOrgMember'; userId: string; x: number; y: number }
  | { type: 'removeOrgMember'; userId: string }
  | { type: 'setOrgParent'; userId: string; parentId: string | null }

export type AgentCommand =
  | { type: 'saveSkill'; id?: string; name: string; instructions: string }
  | { type: 'deleteSkill'; id: string }
  | { type: 'createWorkspaceSkill'; name: string; instructions: string }
  | { type: 'editWorkspaceSkill'; id: string; revision: number; name: string; instructions: string }
  | { type: 'deleteWorkspaceSkill'; id: string; revision: number }
  | { type: 'suggestSkill'; id: string }
  | { type: 'reviewSkill'; id: string; revision: number; name: string; instructions: string; enabled: boolean; publish: boolean }
  | { type: 'declineSkill'; id: string; revision: number }
  | { type: 'chooseAgentModel'; provider: 'codename' }
  | { type: 'chooseAgentModel'; provider: ModelProvider; model: string; effort?: EffortLevel }
  | { type: 'setWorkspaceModel'; configuration: WorkspaceModel | null }

export type RelayCommand =
  | { type: 'editMessage'; messageId: string; message: string }
  | { type: 'deleteMessage'; messageId: string }
  | { type: 'toggleReaction'; messageId: string; emoji: string }
  | { type: 'createChatGroup'; groupId: string; memberIds: string[] }
  | { type: 'addChatMember'; groupId: string; memberId: string }
  | { type: 'renameChat'; groupId: string; name: string }
  | { type: 'leaveChat'; groupId: string }
  | { type: 'removeChatMember'; groupId: string; memberId: string }
  | { type: 'sendMessage'; recipientId: string; message: string; attachments?: string[]; replyTo?: string }

export type Command =
  | OrgChartCommand
  | AgentCommand
  | { type: 'setWorkspaceAccent'; accent: WorkspaceAccent }
  | { type: 'delegate'; userId: string; minutes: number; permissions: Permission[] }
  | { type: 'editDelegation'; id: string; revision: number; minutes: number; permissions: Permission[] }
  | { type: 'endDelegation'; id: string }
  | { type: 'request'; quoteId: string; quantity: number; note: string }
  | { type: 'transition'; orderId: string; status: OrderStatus; note?: string }
  | { type: 'prefer'; supplierId: string; preferred: boolean }
  | { type: 'addRole'; name: string; permissions: Permission[] }
  | { type: 'editRole'; roleId: Role; name: string; permissions: Permission[] }
  | { type: 'removeRole'; roleId: Role }
  | { type: 'permissions'; userId: string; role?: Role; permissions: Permission[] }
  | { type: 'updateProfile'; phone?: string; photo?: string | null }
  | { type: 'addUser'; name: string; email: string; role: Role; permissions: Permission[] }
  | { type: 'removeUser'; userId: string }
  | { type: 'read'; notificationId: string }
  | RelayCommand
  | { type: 'readMany'; notificationIds: readonly string[] }
  | { type: 'financing'; lenderId: string; amountCents: number; purpose: string }

export interface DemoRepository {
  setModelSession(session: ModelSession | null): void
  getSnapshot(): DemoState
  subscribe(listener: () => void): () => void
  execute(userId: string, command: Command): Promise<void>
}

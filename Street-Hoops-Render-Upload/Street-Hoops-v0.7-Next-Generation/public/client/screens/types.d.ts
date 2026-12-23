type View = {
  $: (id: string) => HTMLElement;
  showModal: (kind: string, html: string) => () => boolean;
  showToast: (message: string) => void;
};
type Profile = Record<string, any>;
type Api = ReturnType<typeof import('../api.js').createApi>;
type AccountUpdate = (route: string, body: unknown) => Promise<boolean>;
export type ClientRenderer = import('../../render.js').Renderer;
type State = ReturnType<typeof import('../../simulation.js').createGame>;
export type SoloRef =
  | { kind: 'story'; index: number }
  | { kind: 'training'; index: keyof typeof import('../../shared/training.js').DRILLS };
type ProfileView = View & {
  readonly account: Profile | null;
  content: HTMLElement;
};
export type Settings = import('../settings.js').Settings;
export type OnlineContext = View & {
  platform?: boolean;
  noInvites?:boolean;
  preview?: boolean;
  startFriend?: (command: Record<string, any>) => Promise<void>;
  inviteFriend?: (lobby: string) => string;
  readyFriend?: () => void;
  rankedSize: number;
  startQuickplay: (size?: number) => Promise<void>;
  goMenu: () => void;
  queue: ReturnType<typeof import('../ranked.js').createRankedQueue>;
  hideModal: () => void;
  readonly account: Profile | null;
  cancelQuickSearch: () => void;
  practiceWhileWaiting: () => void;
  offline: boolean;
  preferredPartner: string;
  afterAuth: (() => void) | null;
  openAccount: () => void;
  api: Api;
  viewRevision: () => number;
};
export type AccountContext = ProfileView & {
  offline: boolean;
  identity: ReturnType<typeof import('../account.js').createAccount>;
  signIn: (route: string, credentials: import('../account.js').SignInInput) => Promise<boolean>;
  signOut: () => Promise<boolean>;
  changeCredentials: (
    route: 'email' | 'password',
    body: Record<string, string>,
  ) => Promise<boolean>;
  resetPassword: (token: string, password: string) => Promise<boolean>;
  updateAccount: AccountUpdate;
  startQuickplay: () => Promise<void>;
  afterAuth: (() => void) | null;
  openOnline: () => void;
  requireAccount: (next: () => void) => boolean;
  TYPES: typeof import('../../simulation.js').TYPES;
  openAppearance: () => void;
  openStore: () => void;
};
export type StoreContext = ProfileView & {
  api: Api;
  canReward: () => boolean;
  rewardVideo: () => Promise<boolean>;
  localAppearance: ReturnType<typeof import('../../competitive.js').appearance>;
  renderer: ClientRenderer;
  style: Record<string, unknown>[];
  saveAppearance: (
    value: ReturnType<typeof import('../../competitive.js').appearance>,
  ) => Promise<void>;
  hideModal: () => void;
  offline: boolean;
  openAccount: () => void;
  updateAccount: AccountUpdate;
};
export type SoloContext = ProfileView & {
  requireAccount: (next: () => void) => boolean;
  THEMES: typeof import('../../render.js').THEMES;
  launchSolo: (kind: string, index: string | number) => Promise<void>;
  updateAccount: AccountUpdate;
  startLocal: (practice?: boolean, practiceSpot?: number[] | null) => void;
  startLab: () => void;
  hideModal: () => void;
  navigate: (tab: string) => void;
  soloCurrent: SoloRef | null;
  soloReward: Record<string, any> | null;
  soloDrill: Record<string, any> | null;
  state: State;
  renderer: ClientRenderer;
  claimResult: () => boolean;
  goMenu: () => void;
  showPlayer: () => void;
  previewCourt?: (map: string) => void;
};
export type SettingsContext = View & {
  settings: Settings;
  applyResolution: () => void;
  persist: () => void;
  updateDiagnostics: () => void;
  fallbackRenderer: (reason: string) => void;
  renderer: ClientRenderer;
  hideModal: () => void;
  content: HTMLElement;
  pendingBind: string | null;
  report: () => object;
};
export type HudContext = Omit<View, 'showToast'> & {
  friendlyMatch?: boolean;
  rematchFriend?: () => void;
  settings: Settings;
  state: State;
  local: number;
  mode: string;
  updateSoloHud: () => void;
  soloCurrent: SoloRef | null;
  soloReward: Record<string, any> | null;
  claimResult: () => boolean;
  showSoloResult: () => void;
  rankedSize: number;
  readonly account: Profile | null;
  rankedMatch: boolean;
  rankedReward: Record<string, any> | null;
  startQuickplay: (size?: number) => Promise<void>;
  startLocal: (practice?: boolean, practiceSpot?: number[] | null) => void;
  goMenu: () => void;
};

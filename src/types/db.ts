export type UserStatus = "online" | "idle" | "dnd" | "invisible";

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  avatar_color: string;
  avatar_url?: string | null;
  status: UserStatus;
  custom_status: string;
  bio?: string;
  banner_url?: string | null;
  activity_text?: string | null;
  created_at: string;
}

export interface Friendship {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: "pending" | "accepted";
  created_at?: string | null;
}

export interface CallSignal {
  id: string;
  caller_id: string;
  callee_id: string;
  room_name: string;
  status: "calling" | "accepted" | "declined";
  created_at?: string | null;
}

export interface ServerRole {
  id: string;
  server_id: string;
  name: string;
  color: string;
  permissions: string[];
  position: number;
  created_at?: string | null;
}

export interface ServerBan {
  id: string;
  server_id: string;
  user_id: string;
  reason: string;
  banned_by?: string | null;
  created_at?: string | null;
}

export interface ServerMember {
  id: string;
  server_id: string;
  user_id: string;
  role_id?: string | null;
  muted_until?: string | null;
  nickname?: string;
  joined_at?: string | null;
}

export interface ServerEmoji {
  id: string;
  server_id: string;
  name: string;
  url: string;
  created_at?: string | null;
}

export interface UserNote {
  id: string;
  user_id: string;
  target_id: string;
  note: string;
  created_at?: string | null;
}

export interface UserBlock {
  id: string;
  blocker_id: string;
  blocked_id: string;
  created_at?: string | null;
}

export interface SavedItem {
  id: string;
  user_id: string;
  kind: "message" | "dm";
  ref_id: string;
  channel_id?: string | null;
  dm_user_id?: string | null;
  content: string;
  author_name: string;
  created_at: string;
}

export type PollData = {
  question: string;
  options: string[];
  votes: Record<string, number>;
};

export interface Server {
  id: string;
  name: string;
  short: string;
  owner_id: string;
  invite_code?: string | null;
  banner_url?: string | null;
  welcome_text?: string;
  rules_text?: string;
  invite_max_uses?: number | null;
  invite_expires_at?: string | null;
  invite_uses?: number;
  verification_level?: number;
  created_at: string;
}

export interface Channel {
  id: string;
  server_id: string;
  name: string;
  type: "text" | "voice";
  topic: string;
  position: number;
  category?: string;
  slowmode?: number;
  created_at: string;
}

export type ReactionsMap = Record<string, string[]>;

export interface Message {
  id: string;
  channel_id: string;
  author_id: string;
  content: string;
  image_url?: string | null;
  reactions?: ReactionsMap;
  edited: boolean;
  pinned?: boolean;
  poll?: PollData | null;
  thread_root_id?: string | null;
  created_at: string;
  profiles?: Profile | null;
}

export interface DirectMessage {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  image_url?: string | null;
  reactions?: ReactionsMap;
  pinned?: boolean;
  poll?: PollData | null;
  created_at: string;
}

// ---- v7 ----
export interface AuditLog {
  id: string;
  server_id: string;
  actor_id?: string | null;
  action: string;
  target_id?: string | null;
  target_name?: string | null;
  details?: string | null;
  created_at: string;
}

export interface ServerEvent {
  id: string;
  server_id: string;
  channel_id?: string | null;
  title: string;
  description: string;
  starts_at: string;
  created_by: string;
  created_at?: string;
}

export interface WebhookRow {
  id: string;
  server_id: string;
  channel_id: string;
  name: string;
  token: string;
  created_by: string;
  created_at?: string;
}

export interface PushSubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  created_at?: string;
}

export interface MessageReminder {
  id: string;
  user_id: string;
  remind_at: string;
  title: string;
  body: string;
  url: string;
  done: boolean;
  created_at?: string;
}

export interface ScheduledMessage {
  id: string;
  user_id: string;
  server_id?: string | null;
  channel_id?: string | null;
  receiver_id?: string | null;
  content: string;
  send_at: string;
  created_at?: string;
}

export interface Sticker {
  id: string;
  user_id: string;
  name: string;
  url: string;
  created_at?: string;
}

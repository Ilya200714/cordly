export type UserStatus = "online" | "idle" | "dnd" | "invisible";

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  avatar_color: string;
  avatar_url?: string | null;
  status: UserStatus;
  custom_status: string;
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

export interface ServerMember {
  id: string;
  server_id: string;
  user_id: string;
  joined_at?: string | null;
}

export interface Server {
  id: string;
  name: string;
  short: string;
  owner_id: string;
  invite_code?: string | null;
  created_at: string;
}

export interface Channel {
  id: string;
  server_id: string;
  name: string;
  type: "text" | "voice";
  topic: string;
  position: number;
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
  created_at: string;
}

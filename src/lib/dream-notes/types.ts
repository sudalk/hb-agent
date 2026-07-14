export type DreamNoteIntent = "text" | "draw";
export type DreamNoteTurnStatus = "pending" | "done" | "failed";

export interface DreamNote {
  id: string;
  owner_id: string;
  title: string;
  memory: string;
  persona?: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface DreamNoteTurn {
  id: string;
  note_id: string;
  input_image_url: string;
  transcription: string;
  language: string;
  intent: DreamNoteIntent;
  reply_text?: string;
  draw_prompt?: string;
  output_image_url?: string;
  status: DreamNoteTurnStatus;
  error?: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface DreamNoteWithTurns extends DreamNote {
  turns: DreamNoteTurn[];
}

export interface DreamNoteAnswer {
  transcription: string;
  language: string;
  intent: DreamNoteIntent;
  reply?: string;
  drawPrompt?: string;
  drawStyle?: "sketch" | "doodle" | "color";
  memory?: string;
}

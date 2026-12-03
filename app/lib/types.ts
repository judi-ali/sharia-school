// Shared by server actions and client forms
export type State = {
  errors?: Record<string, string[]>;
  message?: string;
  ok?: boolean;
  values?: Record<string, string>;
  data?: unknown; // extra payload for the page (e.g. generated parent credentials)
};

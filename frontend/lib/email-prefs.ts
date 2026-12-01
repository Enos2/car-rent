// Project: Via Nostra
// File: frontend/lib/email-prefs.ts
// Purpose: The shape of one email setting as the API sends it: which kind of
//          notification, what it is for, whether it can be switched off, and whether
//          the person gets it by email.

export type EmailPreference = {
  kind: string;
  label: string;
  description: string;
  locked: boolean;
  emailEnabled: boolean;
};

// File: frontend/lib/email-prefs.ts
// END OF FILE
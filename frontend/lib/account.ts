// Project: Via Nostra
// File: frontend/lib/account.ts
// Purpose: The shape of the account details the website receives from the API for the
//          settings page.

export type AccountProfile = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  emailVerified: boolean;
  accountType: 'individual' | 'company';
  companyName: string | null;
  roles: string[];
  isStaff: boolean;
  verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  createdAt: string;
};

// File: frontend/lib/account.ts
// END OF FILE
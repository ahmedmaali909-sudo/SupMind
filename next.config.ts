import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Next.js journalise sinon les arguments des Server Functions, dont OTP/mots de passe.
  logging: { serverFunctions: false },
};
export default nextConfig;

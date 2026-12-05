import { runDiscordSync } from "../editor-service.mjs";

export default async () => {
  await runDiscordSync();
  return new Response(null, { status: 204 });
};

export const config = { schedule: "0 14 * * *" };
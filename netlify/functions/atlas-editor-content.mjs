import { handleEditor } from "../editor-service.mjs";

export default request => {
  const resource = new URL(request.url).pathname.split("/").at(-1);
  return handleEditor(request, resource);
};

export const config = {
  path: ["/atlas-api/state", "/atlas-api/images", "/atlas-api/discord", "/atlas-api/media", "/atlas-api/discord-connect", "/atlas-api/discord-profile"],
};

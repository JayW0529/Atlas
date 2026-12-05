import { handleEditor } from "../editor-service.mjs";

export default request => {
  const resource = new URL(request.url).pathname === "/atlas-api/images" ? "images" : "state";
  return handleEditor(request, resource);
};

export const config = {
  path: ["/atlas-api/state", "/atlas-api/images"],
};

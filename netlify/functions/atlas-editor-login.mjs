import { handleEditor } from "../editor-service.mjs";

export default request => handleEditor(request, "login");

export const config = {
  path: "/atlas-api/login",
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

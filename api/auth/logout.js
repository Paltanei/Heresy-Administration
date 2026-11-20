import { handler, redirect } from "../../lib/http.js";
import { clearSession } from "../../lib/auth.js";

export default handler(["GET", "POST"], async (req, res) => redirect(res, "/", [clearSession()]));

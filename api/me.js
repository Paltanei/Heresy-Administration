import { handler, send } from "../lib/http.js";
import { currentUser, publicRead } from "../lib/auth.js";

export default handler(["GET"], async (req, res) => {
  const user = await currentUser(req);
  send(res, 200, {
    user,
    publicRead: publicRead(),
    discord: !!process.env.DISCORD_CLIENT_ID,
    bnet: !!(process.env.BNET_CLIENT_ID && process.env.BNET_CLIENT_SECRET),
    devLogin: !process.env.VERCEL && process.env.DEV_LOGIN === "1",
  });
});

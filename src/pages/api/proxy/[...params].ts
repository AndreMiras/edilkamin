import { NEW_API_URL, OLD_API_URL } from "edilkamin";
import type { NextApiRequest, NextApiResponse } from "next";

const API_URL =
  process.env.NEXT_PUBLIC_USE_LEGACY_API === "true" ? OLD_API_URL : NEW_API_URL;

const handler = async (
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<void> => {
  const { params } = req.query;
  const path = Array.isArray(params) ? params.join("/") : "";
  const resource = API_URL + path;
  const { method, body } = req;
  const headers = {
    Authorization: req.headers.authorization || "",
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const baseOptions = { method, headers };
  const options = body
    ? { ...baseOptions, body: JSON.stringify(body) }
    : baseOptions;
  const response = await fetch(resource, options);
  const { status } = response;
  // Command errors can be empty, HTML, or echo the device and command body.
  // Preserve the HTTP status without passing those details to the browser.
  if (status >= 400 && path === "mqtt/command") {
    await response.body?.cancel();
    res
      .status(status)
      .json({ error: `Device command failed (HTTP ${status})` });
    return;
  }
  const json = await response.json();
  res.status(status).json(json);
};

export default handler;

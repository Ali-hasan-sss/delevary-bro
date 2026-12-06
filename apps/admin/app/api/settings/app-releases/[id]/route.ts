import { proxyJson } from "../../../../../lib/proxy";
import { apiUrl } from "../../../../../lib/session";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(_request: Request, context: Context) {
  const { id } = await context.params;
  return proxyJson(`${apiUrl()}/settings/app-releases/${id}`, {
    method: "DELETE",
  });
}

import * as azdev from "azure-devops-node-api";

export function createAdoContext({ orgUrl, pat }) {
  if (!orgUrl) throw new Error("Missing org URL. Send 'X-Azure-DevOps-Org-Url' header or set AZURE_DEVOPS_ORG_URL.");
  if (!pat) throw new Error("Missing PAT. Send 'Authorization: Bearer <PAT>' header.");

  const authHandler = azdev.getPersonalAccessTokenHandler(pat);
  const connection = new azdev.WebApi(orgUrl, authHandler);

  let apis = null;
  async function getApis() {
    if (apis) return apis;
    apis = {
      workItemTracking: await connection.getWorkItemTrackingApi(),
    };
    return apis;
  }

  return { getApis, orgUrl };
}

import { oc } from "@orpc/contract";
import { openapi } from "@orpc/openapi";
import { whatsappErrors } from "../errors";
import {
  whatsappConnectInputSchema,
  whatsappStatusSchema,
  whatsappTestResultSchema,
  whatsappTokenConnectInputSchema,
} from "../schemas/whatsapp";

export const whatsappContract = {
  getStatus: oc
    .errors(whatsappErrors)
    .meta(
      openapi({
        method: "GET",
        path: "/whatsapp",
        summary: "Get the workspace's WhatsApp connection status",
        tags: ["WhatsApp"],
      }),
    )
    .output(whatsappStatusSchema),
  connect: oc
    .errors(whatsappErrors)
    .meta(
      openapi({
        method: "POST",
        path: "/whatsapp/connect",
        summary: "Connect a WhatsApp Business number",
        description:
          "Exchanges a Meta Embedded Signup code for a token, verifies the number belongs to the selected WhatsApp Business Account, and stores the encrypted token for the workspace.",
        tags: ["WhatsApp"],
      }),
    )
    .input(whatsappConnectInputSchema)
    .output(whatsappStatusSchema),
  connectWithToken: oc
    .errors(whatsappErrors)
    .meta(
      openapi({
        method: "POST",
        path: "/whatsapp/token",
        summary: "Connect a WhatsApp number with an access token",
        description:
          "Verifies a Meta access token and phone number ID with Graph API, optionally checks the number belongs to the given WhatsApp Business Account, and stores the encrypted token for the workspace.",
        tags: ["WhatsApp"],
      }),
    )
    .input(whatsappTokenConnectInputSchema)
    .output(whatsappStatusSchema),
  connectTestNumber: oc
    .errors(whatsappErrors)
    .meta(
      openapi({
        method: "POST",
        path: "/whatsapp/test-number",
        summary: "Connect the server's Meta test number to this workspace",
        description:
          "Development path: binds the number in WHATSAPP_PHONE_NUMBER_ID to the workspace, verifying it with the access token. No owner input required.",
        tags: ["WhatsApp"],
      }),
    )
    .output(whatsappStatusSchema),
  testConnection: oc
    .errors(whatsappErrors)
    .meta(
      openapi({
        method: "POST",
        path: "/whatsapp/test",
        summary: "Check that the connected number still answers the Graph API",
        tags: ["WhatsApp"],
      }),
    )
    .output(whatsappTestResultSchema),
  disconnect: oc
    .errors(whatsappErrors)
    .meta(
      openapi({
        method: "DELETE",
        path: "/whatsapp",
        summary: "Disconnect the workspace's WhatsApp number",
        tags: ["WhatsApp"],
      }),
    )
    .output(whatsappStatusSchema),
};

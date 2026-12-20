"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  WhatsAppConnectionError,
  WhatsAppNotConfiguredError,
  type WhatsAppStatus,
  type WhatsAppTokenConnectInput,
  whatsappTokenConnectInputSchema,
} from "@marshaldesk/shared";
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { Loader2Icon, MessageCircleIcon, RefreshCwIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import {
  SettingsRow,
  SettingsSection,
} from "@/components/dashboard/settings-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { orpc } from "@/lib/orpc/client";
import {
  loadEmbeddedSignupSdk,
  startEmbeddedSignup,
} from "@/lib/whatsapp/embedded-signup";

function connectErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error) {
    const { code } = error as { code: unknown };
    if (code === WhatsAppNotConfiguredError.code) {
      return "WhatsApp isn't set up on this server yet.";
    }
    if (code === WhatsAppConnectionError.code) {
      const { message } = error as { message?: unknown };
      if (typeof message === "string" && message) return message;
    }
  }
  return "Couldn't connect WhatsApp. Check your connection and try again.";
}

export function WhatsAppSection() {
  const queryClient = useQueryClient();
  const { data: status } = useSuspenseQuery(
    orpc.whatsapp.getStatus.queryOptions(),
  );
  const [connecting, setConnecting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [tokenOpen, setTokenOpen] = useState(false);
  const tokenForm = useForm<WhatsAppTokenConnectInput>({
    resolver: zodResolver(whatsappTokenConnectInputSchema),
    defaultValues: { accessToken: "", phoneNumberId: "", wabaId: "" },
  });

  const connected = status.connection !== null;
  const setupRequired = status.mode === "none";
  const testMode = status.mode === "test";

  function onConnected(next: WhatsAppStatus) {
    queryClient.setQueryData(orpc.whatsapp.getStatus.queryKey(), next);
    toast.success("WhatsApp connected", {
      description: next.connection?.displayPhone
        ? `${next.connection.displayPhone} now reaches your agent and inbox.`
        : undefined,
    });
  }

  // Only preload the SDK for the Embedded Signup path.
  useEffect(() => {
    if (status.mode !== "embedded" || !status.appId) return;
    void loadEmbeddedSignupSdk(status.appId, status.graphVersion).catch(() => {
      // The click retries loading and reports the error.
    });
  }, [status.mode, status.appId, status.graphVersion]);

  const connect = useMutation(
    orpc.whatsapp.connect.mutationOptions({
      onSuccess: onConnected,
      onError: (error) => {
        toast.error("Couldn't connect WhatsApp", {
          description: connectErrorMessage(error),
        });
      },
    }),
  );

  const connectTest = useMutation(
    orpc.whatsapp.connectTestNumber.mutationOptions({
      onSuccess: onConnected,
      onError: (error) => {
        toast.error("Couldn't connect WhatsApp", {
          description: connectErrorMessage(error),
        });
      },
    }),
  );

  const connectWithToken = useMutation(
    orpc.whatsapp.connectWithToken.mutationOptions({
      onSuccess: (next) => {
        onConnected(next);
        setTokenOpen(false);
        tokenForm.reset();
      },
      onError: (error) => {
        toast.error("Couldn't connect WhatsApp", {
          description: connectErrorMessage(error),
        });
      },
    }),
  );

  const testConnection = useMutation(
    orpc.whatsapp.testConnection.mutationOptions({
      onSuccess: (result) => {
        if (result.ok) {
          toast.success("Connection is working", {
            description: result.message,
          });
        } else {
          toast.error("Connection check failed", {
            description: result.message,
          });
        }
      },
      onError: (error) => {
        toast.error("Connection check failed", {
          description: connectErrorMessage(error),
        });
      },
    }),
  );

  const disconnect = useMutation(
    orpc.whatsapp.disconnect.mutationOptions({
      onSuccess: (next) => {
        queryClient.setQueryData(orpc.whatsapp.getStatus.queryKey(), next);
        setConfirmOpen(false);
        toast.success("WhatsApp disconnected");
      },
      onError: () => {
        toast.error("Couldn't disconnect WhatsApp", {
          description: "Check your connection and try again.",
        });
      },
    }),
  );

  const busy =
    connecting ||
    connect.isPending ||
    connectTest.isPending ||
    connectWithToken.isPending;
  const disabled = setupRequired || busy || disconnect.isPending;
  const tokenPending =
    tokenForm.formState.isSubmitting || connectWithToken.isPending;
  const tokenErrors = tokenForm.formState.errors;

  const onSubmitToken = tokenForm.handleSubmit((values) =>
    connectWithToken.mutate(values),
  );

  async function handleConnect() {
    if (status.mode === "test") {
      connectTest.mutate();
      return;
    }
    if (status.mode !== "embedded" || !status.appId || !status.configId) return;
    setConnecting(true);
    try {
      const fb = await loadEmbeddedSignupSdk(status.appId, status.graphVersion);
      const result = await startEmbeddedSignup(fb, status.configId);
      connect.mutate(result);
    } catch (error) {
      toast.error("Couldn't connect WhatsApp", {
        description: error instanceof Error ? error.message : "Try again.",
      });
    } finally {
      setConnecting(false);
    }
  }

  const connectError = connect.error ?? connectTest.error;

  return (
    <SettingsSection
      id="whatsapp"
      title="WhatsApp"
      description="Answer customers on WhatsApp with the same agent and inbox."
    >
      <SettingsRow
        label="Connection"
        description="Connect the business's WhatsApp number so messages reach this workspace."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={connected && !setupRequired ? "secondary" : "outline"}
          >
            {setupRequired
              ? "Setup required"
              : connected
                ? "Connected"
                : "Not connected"}
          </Badge>
          {status.connection?.displayPhone ? (
            <span className="font-mono text-sm">
              {status.connection.displayPhone}
            </span>
          ) : null}
        </div>

        {setupRequired ? (
          <p className="text-[13px]/snug text-muted-foreground">
            This is a one-time platform setup, not something business owners do.
            The server is missing{" "}
            {status.missing.map((name, index) => (
              <span key={name}>
                <code>{name}</code>
                {index < status.missing.length - 1 ? ", " : ""}
              </span>
            ))}
            . A platform admin sets them in <code>apps/web/.env.local</code> and
            restarts the server.
            {status.tokenConnectAvailable
              ? " You can still connect your own number with an access token."
              : null}
          </p>
        ) : null}

        {testMode ? (
          <p className="text-[13px]/snug text-muted-foreground">
            Development mode: the main Connect WhatsApp button uses the Meta
            test number from the server environment. To connect a different
            number, use an access token.
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            onClick={handleConnect}
            disabled={disabled}
            title={
              setupRequired
                ? `Platform setup required: set ${status.missing.join(", ")}`
                : undefined
            }
          >
            {busy ? (
              <Loader2Icon
                className="animate-spin"
                data-icon="inline-start"
                aria-hidden
              />
            ) : (
              <MessageCircleIcon data-icon="inline-start" aria-hidden />
            )}
            {connected ? "Reconnect" : "Connect WhatsApp"}
          </Button>
          {status.tokenConnectAvailable ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || disconnect.isPending}
              onClick={() => {
                tokenForm.reset();
                connectWithToken.reset();
                setTokenOpen(true);
              }}
            >
              Use access token
            </Button>
          ) : null}
          {connected ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || disconnect.isPending}
              onClick={() => testConnection.mutate()}
            >
              {testConnection.isPending ? (
                <Loader2Icon
                  className="animate-spin"
                  data-icon="inline-start"
                  aria-hidden
                />
              ) : (
                <RefreshCwIcon data-icon="inline-start" aria-hidden />
              )}
              Test connection
            </Button>
          ) : null}
          {connected ? (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={busy || disconnect.isPending}
              onClick={() => {
                disconnect.reset();
                setConfirmOpen(true);
              }}
            >
              Disconnect
            </Button>
          ) : null}
        </div>

        {connectError ? (
          <FieldError>{connectErrorMessage(connectError)}</FieldError>
        ) : null}
      </SettingsRow>

      <SettingsRow
        label="Webhook"
        description="Meta posts new messages here so they reach the agent."
      >
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={status.webhookConfigured ? "secondary" : "outline"}>
            {status.webhookConfigured ? "Ready" : "Not configured"}
          </Badge>
          <code className="text-xs text-muted-foreground">
            /api/whatsapp/webhook
          </code>
        </div>
        {status.webhookConfigured ? null : (
          <p className="text-[13px]/snug text-muted-foreground">
            Set <code>WHATSAPP_VERIFY_TOKEN</code> and{" "}
            <code>WHATSAPP_APP_SECRET</code> so Meta&apos;s callback can be
            verified.
          </p>
        )}
      </SettingsRow>

      <Dialog
        open={tokenOpen}
        onOpenChange={(next) => {
          if (tokenPending) return;
          connectWithToken.reset();
          setTokenOpen(next);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Connect with an access token</DialogTitle>
            <DialogDescription>
              Paste the WhatsApp credentials from your Meta app. We check them
              with Meta before saving.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={onSubmitToken}
            noValidate
          >
            <Field data-invalid={!!tokenErrors.accessToken}>
              <FieldLabel htmlFor="wa-access-token">Access token</FieldLabel>
              <Input
                id="wa-access-token"
                type="password"
                autoComplete="off"
                placeholder="EAAG..."
                aria-invalid={!!tokenErrors.accessToken}
                {...tokenForm.register("accessToken")}
              />
              {tokenErrors.accessToken ? (
                <FieldError errors={[tokenErrors.accessToken]} />
              ) : (
                <FieldDescription>
                  Meta Developer Console → your app → WhatsApp → API Setup. For
                  a permanent connection, use a System User token with the
                  whatsapp_business_messaging permission.
                </FieldDescription>
              )}
            </Field>
            <Field data-invalid={!!tokenErrors.phoneNumberId}>
              <FieldLabel htmlFor="wa-phone-id">Phone number ID</FieldLabel>
              <Input
                id="wa-phone-id"
                inputMode="numeric"
                placeholder="1516057811591552"
                aria-invalid={!!tokenErrors.phoneNumberId}
                {...tokenForm.register("phoneNumberId")}
              />
              <FieldError errors={[tokenErrors.phoneNumberId]} />
            </Field>
            <Field data-invalid={!!tokenErrors.wabaId}>
              <FieldLabel htmlFor="wa-waba-id">
                WhatsApp Business Account ID (optional)
              </FieldLabel>
              <Input
                id="wa-waba-id"
                inputMode="numeric"
                placeholder="Leave blank if you aren't sure"
                aria-invalid={!!tokenErrors.wabaId}
                {...tokenForm.register("wabaId")}
              />
              {tokenErrors.wabaId ? (
                <FieldError errors={[tokenErrors.wabaId]} />
              ) : (
                <FieldDescription>
                  Adding it lets the app subscribe to webhook events
                  automatically.
                </FieldDescription>
              )}
            </Field>
            {connectWithToken.error ? (
              <FieldError>
                {connectErrorMessage(connectWithToken.error)}
              </FieldError>
            ) : null}
            <DialogFooter>
              <DialogClose
                render={<Button type="button" variant="outline" />}
                disabled={tokenPending}
              >
                Cancel
              </DialogClose>
              <Button type="submit" disabled={tokenPending}>
                {tokenPending ? (
                  <Loader2Icon
                    className="animate-spin"
                    data-icon="inline-start"
                    aria-hidden
                  />
                ) : null}
                Connect
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={confirmOpen}
        onOpenChange={(next) => {
          if (disconnect.isPending) return;
          if (next) disconnect.reset();
          setConfirmOpen(next);
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="leading-snug">
              Disconnect WhatsApp?
            </DialogTitle>
            <DialogDescription>
              Customers on WhatsApp stop reaching your agent and inbox until you
              reconnect.
            </DialogDescription>
          </DialogHeader>
          {disconnect.isError ? (
            <FieldError>Couldn&apos;t disconnect. Try again.</FieldError>
          ) : null}
          <DialogFooter>
            <DialogClose
              render={<Button type="button" variant="outline" />}
              disabled={disconnect.isPending}
            >
              Cancel
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate()}
            >
              {disconnect.isPending ? (
                <Loader2Icon
                  className="animate-spin"
                  data-icon="inline-start"
                  aria-hidden
                />
              ) : null}
              Disconnect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  );
}

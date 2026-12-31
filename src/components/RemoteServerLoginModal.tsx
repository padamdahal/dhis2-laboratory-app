import React, { useState } from "react";
import {
  Button,
  ButtonStrip,
  CssReset,
  CssVariables,
  InputField,
  Modal,
  ModalActions,
  ModalContent,
  ModalTitle,
  NoticeBox,
} from "@dhis2/ui";
import {
  connectRemoteDhis2Server,
  enableLocalMockServer,
  type DevProxyStatus,
} from "../utils/shellConfig";

const LAST_SERVER_KEY = "DHIS2_LAST_REMOTE_URL";

interface RemoteServerLoginModalProps {
  appName: string;
  onConnected: (status: DevProxyStatus) => void;
}

export const RemoteServerLoginModal: React.FC<RemoteServerLoginModalProps> = ({
  appName,
  onConnected,
}) => {
  const [server, setServer] = useState<string>(() => {
    try {
      return window.localStorage.getItem(LAST_SERVER_KEY) || "";
    } catch {
      return "";
    }
  });
  const [username, setUsername] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [isDirty, setIsDirty] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [mockLoading, setMockLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsDirty(true);
    setError(null);

    if (!server.trim() || !username.trim() || !password) {
      return;
    }

    setSubmitting(true);
    try {
      const normalized = server.trim().replace(/\/+$/, "");
      const status = await connectRemoteDhis2Server({
        targetUrl: normalized,
        username: username.trim(),
        password,
      });
      try {
        window.localStorage.setItem(LAST_SERVER_KEY, normalized);
      } catch {
        // Ignore storage write errors
      }
      onConnected(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in to DHIS2 server.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUseMock = async () => {
    setError(null);
    setMockLoading(true);
    try {
      const status = await enableLocalMockServer();
      onConnected(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start local mock server.");
    } finally {
      setMockLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f3f5f7]">
      <CssReset />
      <CssVariables spacers colors />

      <Modal small dataTest="dhis2-appshell-remote-login">
        <form onSubmit={handleSignIn}>
          <ModalTitle>Sign in to DHIS2 — {appName}</ModalTitle>
          <ModalContent>
            <p className="text-xs text-[#4a5768] mb-4 leading-relaxed">
              Enter your target DHIS2 instance URL and credentials to test inside the DHIS2 App
              Shell. Requests are proxied through the dev server so CORS and cross-site cookie
              restrictions will not block login.
            </p>

            {error && (
              <div className="mb-4">
                <NoticeBox error title="Could not sign in">
                  {error}
                </NoticeBox>
              </div>
            )}

            <div className="space-y-3.5">
              <InputField
                label="DHIS2 Server URL"
                name="server"
                type="url"
                placeholder="https://play.im.dhis2.org/stable-2-41-3"
                helpText="Include context path if applicable (e.g. https://host/ephc)"
                value={server}
                error={isDirty && !server.trim()}
                validationText={isDirty && !server.trim() ? "Server URL is required" : undefined}
                onChange={({ value }) => setServer(value || "")}
                disabled={submitting || mockLoading}
              />

              <InputField
                label="Username"
                name="username"
                type="text"
                autoComplete="username"
                value={username}
                error={isDirty && !username.trim()}
                validationText={isDirty && !username.trim() ? "Username is required" : undefined}
                onChange={({ value }) => setUsername(value || "")}
                disabled={submitting || mockLoading}
              />

              <InputField
                label="Password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                error={isDirty && !password}
                validationText={isDirty && !password ? "Password is required" : undefined}
                onChange={({ value }) => setPassword(value || "")}
                disabled={submitting || mockLoading}
              />
            </div>
          </ModalContent>
          <ModalActions>
            <ButtonStrip end>
              <Button
                secondary
                type="button"
                disabled={submitting || mockLoading}
                onClick={handleUseMock}
              >
                {mockLoading ? "Starting mock…" : "Use local mock"}
              </Button>
              <Button primary type="submit" disabled={submitting || mockLoading}>
                {submitting ? "Signing in…" : "Sign in"}
              </Button>
            </ButtonStrip>
          </ModalActions>
        </form>
      </Modal>
    </div>
  );
};

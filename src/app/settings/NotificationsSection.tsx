// Settings › Notifications: push notifications when someone else adds a task,
// note, project or capture. Off by default and switched on per device: the
// browser is asked for permission only when the switch is turned on. Shows
// this person's devices, with Remove, and a test notification for this one.

import { useCallback, useEffect, useId, useState } from "react";
import type { PushDeviceInfo, PushStateResponse } from "../../shared/api";
import { formatDateTime } from "../../shared/format";
import { api, errorMessage } from "../api";
import { CheckIcon } from "../components/icons";
import { TimeAgo } from "../components/ui";
import { PUSH_DEVICE_KEY, applicationServerKey, deviceName, permissionProblem, pushSupported } from "../lib/push";
import { attempt, showToast } from "../toast";
import { SettingsCard } from "./SettingsCard";

/** The id this browser stored when it registered, if any. */
function storedDeviceId(): string | null {
  try {
    return window.localStorage.getItem(PUSH_DEVICE_KEY);
  } catch {
    return null;
  }
}

function storeDeviceId(id: string | null): void {
  try {
    if (id === null) window.localStorage.removeItem(PUSH_DEVICE_KEY);
    else window.localStorage.setItem(PUSH_DEVICE_KEY, id);
  } catch {
    // Storage is blocked: the switch then shows off after a reload, and the device can be removed from the list.
  }
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export function NotificationsSection() {
  const id = useId();
  const supported = pushSupported(window);
  const [state, setState] = useState<PushStateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [thisDevice, setThisDevice] = useState<string | null>(storedDeviceId);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.push().then(
      (response) => {
        setState(response);
        setError(null);
        // A device removed elsewhere (or by the push service) is no longer this one.
        const stored = storedDeviceId();
        if (stored !== null && !response.devices.some((d) => d.id === stored)) {
          storeDeviceId(null);
          setThisDevice(null);
        }
      },
      (err: unknown) => setError(errorMessage(err)),
    );
  }, []);
  useEffect(load, [load]);

  const on = thisDevice !== null && (state?.devices.some((d) => d.id === thisDevice) ?? false);
  const serverReady = state?.enabled === true && state.public_key !== null;

  const switchOn = async (publicKey: string) => {
    const permission = await Notification.requestPermission();
    const problem = permissionProblem(permission);
    if (problem) {
      showToast(problem, "error");
      return;
    }
    const registration = await navigator.serviceWorker.ready;
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(publicKey) }));
    const json = subscription.toJSON();
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!json.endpoint || !p256dh || !auth) {
      showToast("The browser gave an incomplete subscription. Please try again.", "error");
      return;
    }
    const { device } = await api.registerPushDevice({ endpoint: json.endpoint, keys: { p256dh, auth } });
    storeDeviceId(device.id);
    setThisDevice(device.id);
    load();
  };

  const removeDevice = async (device: PushDeviceInfo) => {
    await api.removePushDevice(device.id);
    if (device.id === thisDevice) {
      const subscription = await currentSubscription();
      await subscription?.unsubscribe();
      storeDeviceId(null);
      setThisDevice(null);
    }
    load();
  };

  const toggle = async () => {
    setBusy(true);
    await attempt(async () => {
      if (on) {
        const device = state?.devices.find((d) => d.id === thisDevice);
        if (device) await removeDevice(device);
      } else if (state?.public_key) {
        await switchOn(state.public_key);
      }
    });
    setBusy(false);
  };

  const remove = async (device: PushDeviceInfo) => {
    setBusy(true);
    await attempt(() => removeDevice(device));
    setBusy(false);
  };

  const sendTest = async () => {
    if (thisDevice === null) return;
    setBusy(true);
    const result = await attempt(() => api.testPush(thisDevice));
    setBusy(false);
    if (!result) return;
    if (result.delivered) showToast("A test notification is on its way.");
    else if (result.removed) {
      storeDeviceId(null);
      setThisDevice(null);
      load();
      showToast("The browser says this device can no longer be reached, so it was removed. Switch notifications on again.", "error");
    } else showToast("The test notification could not be delivered. Please try again later.", "error");
  };

  return (
    <SettingsCard id="notifications" title="Notifications" description="Only what someone does for you. Never your own changes.">
      <p className="help">
        Get a notification on this device when someone else, or Claude, adds a task, note or project, or a voice note,
        email or text arrives in the Inbox. You are not told about what you add yourself. Notifications are off until you
        switch them on, one device at a time.
      </p>
      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
      {state && !state.enabled && (
        <p className="notice" role="status">
          Notifications are not set up on this planner yet: the server has no push keys. The planner's owner adds them
          once (SETUP.md explains how).
        </p>
      )}
      {!supported && <p className="muted">This browser cannot show notifications from the planner.</p>}
      <div className="switch-row">
        <div className="switch-text">
          <span className="switch-label" id={`${id}-label`}>
            Notifications on this device
          </span>
          <span className="help" id={`${id}-note`}>
            The browser asks for permission when you switch this on. Notifications are delivered through the push service of
            your browser's maker (Google, Mozilla, Apple or Microsoft), encrypted so that only your device can read them.
          </span>
        </div>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={on}
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-note`}
          disabled={busy || !supported || !serverReady}
          onClick={() => void toggle()}
        >
          <span className="switch-track" aria-hidden="true">
            <span className="switch-thumb" />
          </span>
        </button>
      </div>
      <p className="help">
        On iPhone and iPad, notifications only arrive in the planner added to the Home Screen (iOS 16.4 or later).
      </p>
      <div className="button-row">
        <span className={on ? "chip chip--ok" : "chip"}>
          {on && <CheckIcon size={12} />}
          {on ? "On for this device" : "Off on this device"}
        </span>
        <button type="button" className="button" disabled={busy || !on} onClick={() => void sendTest()}>
          Send a test
        </button>
      </div>
      {state && state.devices.length > 0 && (
        <>
          <h3>Your devices</h3>
          <ul className="sessions">
            {state.devices.map((device) => (
              <li key={device.id} className="session-row">
                <div className="session-info">
                  <p className="session-device">
                    {deviceName(device.user_agent_class)}
                    {device.id === thisDevice && <span className="badge badge--current">This device</span>}
                  </p>
                  <p className="muted small">
                    Switched on {formatDateTime(device.created_at)}
                    {device.last_ok_at ? (
                      <>
                        {" "}
                        · last notification <TimeAgo ts={device.last_ok_at} />
                      </>
                    ) : null}
                  </p>
                </div>
                <button type="button" className="button button--small button--danger" disabled={busy} onClick={() => void remove(device)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </SettingsCard>
  );
}

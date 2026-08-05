import React, { useCallback, useEffect, useState } from "react";
import { get, post } from "../api";
import { useEvent } from "../hooks/useWebSocket";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { RotateCw, RefreshCw, Download } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type OtaStage =
  | "idle"
  | "checking"
  | "downloading"
  | "verifying"
  | "flashing"
  | "ready"
  | "failed";

interface ConnectorOtaStatus {
  inProgress: boolean;
  stage: OtaStage;
  currentVersion: string;
  targetVersion: string | null;
  activeSlot: "A" | "B" | "unknown";
  inactiveSlot: "A" | "B" | "unknown";
  supported: boolean;
  rebootRequired: boolean;
  updateAvailable: boolean | null;
  availableVersion: string | null;
  bytesComplete: number | null;
  bytesTotal: number | null;
  percent: number | null;
  speedBytesPerSecond: number | null;
  error: string | null;
}

interface ConnectorOtaCheck {
  updateAvailable: boolean;
  currentVersion: string;
  version: string | null;
  channel: string;
  size: number | null;
  message?: string;
}

function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "Unknown";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

function errorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw);
    return parsed.error ?? raw;
  } catch {
    return raw;
  }
}

function stageLabel(stage: OtaStage): string {
  switch (stage) {
    case "downloading":
      return "Downloading";
    case "verifying":
      return "Verifying";
    case "flashing":
      return "Flashing";
    case "ready":
      return "Ready to reboot";
    case "failed":
      return "Failed";
    case "checking":
      return "Checking";
    default:
      return "Idle";
  }
}

export function Settings() {
  const [info, setInfo] = useState<any>(null);
  const [otaStatus, setOtaStatus] = useState<ConnectorOtaStatus | null>(null);
  const [otaCheck, setOtaCheck] = useState<ConnectorOtaCheck | null>(null);
  const [otaBusy, setOtaBusy] = useState<"check" | "start" | null>(null);
  const [otaError, setOtaError] = useState<string | null>(null);

  useEffect(() => {
    get("/api/info").then(setInfo).catch(() => { });
  }, []);

  useEffect(() => {
    get<ConnectorOtaStatus>("/api/ota/connector/status")
      .then(setOtaStatus)
      .catch(() => { });
  }, []);

  useEvent(
    "connector.ota.status",
    useCallback((status: ConnectorOtaStatus) => {
      setOtaStatus(status);
      if (status.error) setOtaError(status.error);
    }, [])
  );

  const handleOtaCheck = async () => {
    if (otaBusy || otaStatus?.inProgress) return;
    setOtaBusy("check");
    setOtaError(null);
    try {
      const result = await post<ConnectorOtaCheck>("/api/ota/connector/check", {
        channel: "stable",
      });
      setOtaCheck(result);
      const status = await get<ConnectorOtaStatus>("/api/ota/connector/status");
      setOtaStatus(status);
    } catch (err) {
      setOtaError(errorMessage(err));
    } finally {
      setOtaBusy(null);
    }
  };

  const handleOtaStart = async () => {
    if (otaBusy || otaStatus?.inProgress || !otaCheck?.version) return;
    setOtaBusy("start");
    setOtaError(null);
    try {
      const status = await post<ConnectorOtaStatus>("/api/ota/connector/start", {
        channel: otaCheck.channel,
        targetVersion: otaCheck.version,
      });
      setOtaStatus(status);
    } catch (err) {
      setOtaError(errorMessage(err));
    } finally {
      setOtaBusy(null);
    }
  };

  const progressValue = otaStatus?.percent ?? 0;
  const showProgress =
    otaStatus?.inProgress &&
    ["downloading", "verifying", "flashing"].includes(otaStatus.stage);
  const installableUpdate = Boolean(otaCheck?.updateAvailable && otaCheck.version);

  return (
    <div>
      <div className="mb-10">
        <h2 className="text-3xl font-semibold tracking-tight text-fg">
          Settings
        </h2>
        <p className="mt-2 text-secondary">
          View system info and configure your connector.
        </p>
      </div>

      <div className="space-y-8">
        <section>
          <h3 className="mb-4 text-xs font-medium uppercase tracking-widest text-muted">
            System
          </h3>
          <Card>
            <CardContent>
              <div className="space-y-3">
                {[
                  ["Connector Version", info?.version ?? "Unknown"],
                  ["OS Version", info?.osVersion ?? "Unknown"],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between rounded-lg bg-bg px-3 py-2.5">
                    <span className="text-sm text-secondary">{label}</span>
                    <span className="text-sm font-medium text-fg">{value}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </section>

        <section>
          <h3 className="mb-4 text-xs font-medium uppercase tracking-widest text-muted">
            Updates
          </h3>
          <Card>
            <CardContent className="space-y-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-fg">Connector OS</p>
                    {otaStatus && (
                      <Badge
                        variant={otaStatus.stage === "failed" ? "destructive" : otaStatus.rebootRequired ? "success" : "secondary"}
                      >
                        {stageLabel(otaStatus.stage)}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleOtaCheck}
                    disabled={otaBusy !== null || otaStatus?.inProgress}
                  >
                    <RefreshCw className={otaBusy === "check" ? "size-3.5 animate-spin" : "size-3.5"} />
                    {otaBusy === "check" ? "Checking" : "Check"}
                  </Button>
                  <Button
                    size="sm"
                    onClick={handleOtaStart}
                    disabled={!installableUpdate || otaBusy !== null || otaStatus?.inProgress || otaStatus?.rebootRequired}
                  >
                    <Download className="size-3.5" />
                    {otaBusy === "start" ? "Starting" : "Update"}
                  </Button>
                  {otaStatus?.rebootRequired && (
                    <Button size="sm" onClick={() => post("/api/power/reboot")}>
                      <RotateCw className="size-3.5" />
                      Reboot
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                {[
                  ["Current Version", otaStatus?.currentVersion ?? info?.version ?? "Unknown"],
                  ["Available Version", otaCheck?.version ?? otaStatus?.availableVersion ?? "None"],
                  ["Package Size", formatBytes(otaCheck?.size)],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between rounded-lg bg-bg px-3 py-2.5">
                    <span className="text-sm text-secondary">{label}</span>
                    <span className="text-sm font-medium text-fg">{value}</span>
                  </div>
                ))}
              </div>

              {showProgress && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-secondary">
                    <span>{stageLabel(otaStatus.stage)}</span>
                    <span>{otaStatus.percent !== null ? `${otaStatus.percent}%` : formatBytes(otaStatus.bytesComplete)}</span>
                  </div>
                  <Progress value={progressValue} />
                </div>
              )}

              {otaCheck && !otaCheck.updateAvailable && (
                <p className="text-sm text-secondary">
                  {otaCheck.message ?? "Connector is up to date."}
                </p>
              )}

              {otaStatus?.rebootRequired && (
                <Alert>
                  <AlertDescription>Update staged. Reboot to finish.</AlertDescription>
                </Alert>
              )}

              {otaError && (
                <Alert variant="destructive">
                  <AlertDescription>{otaError}</AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        </section>

        <section>
          <h3 className="mb-4 text-xs font-medium uppercase tracking-widest text-destructive/60">
            Danger Zone
          </h3>
          <Card className="border-destructive/20">
            <CardContent>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium text-fg">Reboot Device</p>
                  <p className="mt-0.5 text-sm text-secondary">
                    Temporarily disconnects all services while the device restarts.
                  </p>
                </div>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" size="sm" className="shrink-0">
                      <RotateCw className="size-3.5" />
                      Reboot
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Reboot Connector</AlertDialogTitle>
                      <AlertDialogDescription>
                        Are you sure you want to reboot the device? This will temporarily disconnect all services.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => post("/api/power/reboot")}>
                        Reboot
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}

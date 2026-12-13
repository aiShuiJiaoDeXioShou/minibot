/** 机器页：机器列表、每台机器的台账和上面的 Bot、改名、移除、在这台机器上新建 Bot、加机器的命令（PRD P-3）。 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { LoadError, Loading } from "@/components/layout.tsx";
import { errorText } from "@/lib/api.ts";
import { addMachineCommands } from "@/lib/commands.ts";
import { botsQuery } from "@/lib/queries/bots.ts";
import { machinesQuery, useRemoveMachine, useRenameMachine } from "@/lib/queries/machines.ts";
import { settingsQuery } from "@/lib/queries/settings.ts";
import { useNow } from "@/lib/use-now.ts";
import { NewBot } from "@/pages/new-bot.tsx";
import { MachinesView } from "@/views/machines.tsx";

/** 机器页。加机器的命令用设置里的 server 地址和加入密钥拼。 */
export function MachinesPage() {
  const now = useNow(false);
  const machines = useQuery(machinesQuery);
  const bots = useQuery(botsQuery);
  const settings = useQuery(settingsQuery);
  const rename = useRenameMachine();
  const remove = useRemoveMachine();
  const [newBotOn, setNewBotOn] = useState<string>();
  if (!machines.data || !bots.data || !settings.data) {
    const failed = [machines, bots, settings].find((q) => q.isError);
    return failed ? (
      <LoadError
        what="机器列表"
        error={errorText(failed.error)}
        onRetry={() => void failed.refetch()}
      />
    ) : (
      <Loading />
    );
  }
  return (
    <>
      <MachinesView
        machines={machines.data}
        bots={bots.data}
        addCommands={addMachineCommands(settings.data.serverUrl, settings.data.joinKey)}
        now={now}
        onRename={(id, name) => rename.mutateAsync({ id, name })}
        onRemove={(id) => remove.mutateAsync(id)}
        onNewBot={setNewBotOn}
      />
      <NewBot
        open={Boolean(newBotOn)}
        onOpenChange={(open) => !open && setNewBotOn(undefined)}
        machineId={newBotOn}
      />
    </>
  );
}

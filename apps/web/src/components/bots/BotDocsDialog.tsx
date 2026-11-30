import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  BOT_DOC_CONTENT_MAX_LENGTH,
  BOT_DOC_TITLE_MAX_LENGTH,
  type Bot,
  type BotDoc,
  type EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { CheckIcon, CopyIcon, FileTextIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import { requestConfirmDialog } from "../../confirmDialog";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import { cn } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import ChatMarkdown from "../ChatMarkdown";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { reportBotFailure } from "./botActions";

export function BotDocsDialog({
  environmentId,
  bot,
  initialDocId,
  startCreating = false,
  canEdit = true,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly bot: Bot;
  readonly initialDocId?: string | null;
  readonly startCreating?: boolean;
  readonly canEdit?: boolean;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const docs = bot.docs ?? [];
  const getDoc = useAtomCommand(serverEnvironment.getBotDoc, { label: "bot get doc" });
  const upsertDoc = useAtomCommand(serverEnvironment.upsertBotDoc, { label: "bot save doc" });
  const deleteDoc = useAtomCommand(serverEnvironment.deleteBotDoc, { label: "bot delete doc" });
  const { copyToClipboard, isCopied } = useCopyToClipboard();

  const [selectedId, setSelectedId] = useState<string | null>(
    startCreating ? null : (initialDocId ?? docs[0]?.id ?? null),
  );
  const [loadedDoc, setLoadedDoc] = useState<BotDoc | null>(null);
  const [editing, setEditing] = useState(startCreating);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);

  const selectedSummary =
    selectedId === null ? null : (docs.find((candidate) => candidate.id === selectedId) ?? null);
  const selectedUpdatedAt = selectedSummary?.updatedAt ?? null;
  const activeDoc =
    selectedId !== null &&
    loadedDoc !== null &&
    loadedDoc.id === selectedId &&
    (selectedUpdatedAt === null || loadedDoc.updatedAt === selectedUpdatedAt)
      ? loadedDoc
      : null;
  const loading = selectedId !== null && activeDoc === null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the selected document body from the server when selection or updatedAt changes
  useEffect(() => {
    if (!loading || selectedId === null) return;
    let cancelled = false;
    void getDoc({ environmentId, input: { botId: bot.id, docId: selectedId } }).then((result) => {
      if (cancelled) return;
      if (result._tag === "Success") {
        setLoadedDoc(result.value.doc);
      } else if (!isAtomCommandInterrupted(result)) {
        reportBotFailure(gt("Could not load document"), squashAtomCommandFailure(result));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [bot.id, environmentId, getDoc, gt, loading, selectedId]);

  const startNewDoc = () => {
    setSelectedId(null);
    setLoadedDoc(null);
    setTitle("");
    setContent("");
    setEditing(true);
  };

  const startEditDoc = () => {
    if (!activeDoc) return;
    setTitle(activeDoc.title);
    setContent(activeDoc.content);
    setEditing(true);
  };

  const saveDoc = async () => {
    if (saving || !title.trim()) return;
    setSaving(true);
    const result = await upsertDoc({
      environmentId,
      input: {
        botId: bot.id,
        ...(selectedId ? { docId: selectedId } : {}),
        title: title.trim(),
        content,
      },
    });
    setSaving(false);
    if (result._tag === "Success") {
      const savedList = result.value.bot.docs ?? [];
      const matched =
        (selectedId ? savedList.find((candidate) => candidate.id === selectedId) : undefined) ??
        savedList.find(
          (candidate) => candidate.title.toLowerCase() === title.trim().toLowerCase(),
        ) ??
        savedList[0];
      setSelectedId(matched?.id ?? null);
      setEditing(false);
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not save document"), squashAtomCommandFailure(result));
    }
  };

  const removeDoc = async () => {
    if (!selectedId || !activeDoc || saving) return;
    const message = `${gt('Delete "{title}"?', { title: activeDoc.title })}\n${gt("This document will be permanently removed from this bot.")}`;
    const confirmed =
      (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message);
    if (!confirmed) return;
    setSaving(true);
    const result = await deleteDoc({
      environmentId,
      input: { botId: bot.id, docId: selectedId },
    });
    setSaving(false);
    if (result._tag === "Success") {
      const remaining = result.value.bot.docs ?? [];
      setSelectedId(remaining[0]?.id ?? null);
      setLoadedDoc(null);
      setEditing(false);
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      reportBotFailure(gt("Could not delete document"), squashAtomCommandFailure(result));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>
            {bot.name} · <T>Docs</T>
          </DialogTitle>
          <DialogDescription>
            <T>Markdown reports, meeting notes, plans, and drafts saved by this bot or by you.</T>
          </DialogDescription>
        </DialogHeader>

        <DialogPanel>
          <div className="flex h-[min(65dvh,34rem)] min-h-0 flex-col rounded-lg border border-border/60 sm:flex-row">
            <aside className="flex w-full shrink-0 flex-col border-b border-border/60 sm:w-56 sm:border-r sm:border-b-0">
              <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
                <span className="text-xs font-medium text-muted-foreground">
                  <T>Documents</T> ({docs.length})
                </span>
                {canEdit ? (
                  <Button size="xs" variant="outline" onClick={startNewDoc}>
                    <PlusIcon />
                    <T>New</T>
                  </Button>
                ) : null}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                {docs.length === 0 ? (
                  <p className="px-2 py-4 text-xs text-muted-foreground">
                    <T>No documents yet.</T>
                  </p>
                ) : (
                  <ul className="space-y-0.5">
                    {docs.map((doc) => {
                      const active = !editing && selectedId === doc.id;
                      return (
                        <li key={doc.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(false);
                              setSelectedId(doc.id);
                            }}
                            className={cn(
                              "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                              active
                                ? "bg-accent font-medium text-foreground"
                                : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                            )}
                          >
                            <FileTextIcon className="size-3.5 shrink-0 opacity-70" />
                            <span className="min-w-0 flex-1 truncate">{doc.title}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </aside>

            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              {editing ? (
                <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
                  <Input
                    value={title}
                    maxLength={BOT_DOC_TITLE_MAX_LENGTH}
                    placeholder={gt("Document title (e.g. Farmacia Mayo Plan)")}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                  <Textarea
                    className="min-h-0 flex-1 resize-none"
                    value={content}
                    maxLength={BOT_DOC_CONTENT_MAX_LENGTH}
                    placeholder={gt("Write Markdown content here…")}
                    onChange={(event) => setContent(event.target.value)}
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={saving}
                      onClick={() => {
                        setEditing(false);
                        if (selectedId === null && docs[0]) {
                          setSelectedId(docs[0].id);
                        }
                      }}
                    >
                      <T>Cancel</T>
                    </Button>
                    <Button
                      size="sm"
                      disabled={saving || !title.trim()}
                      onClick={() => void saveDoc()}
                    >
                      <T>Save document</T>
                    </Button>
                  </div>
                </div>
              ) : loading ? (
                <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
                  <T>Loading document…</T>
                </div>
              ) : activeDoc ? (
                <>
                  <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-2.5">
                    <h4 className="min-w-0 truncate text-sm font-semibold text-foreground">
                      {activeDoc.title}
                    </h4>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="xs"
                        variant="ghost-muted"
                        onClick={() => copyToClipboard(activeDoc.content, undefined)}
                      >
                        {isCopied ? <CheckIcon /> : <CopyIcon />}
                        <T>Copy</T>
                      </Button>
                      {canEdit ? (
                        <>
                          <Button size="xs" variant="ghost-muted" onClick={startEditDoc}>
                            <PencilIcon />
                            <T>Edit</T>
                          </Button>
                          <Button
                            size="xs"
                            variant="ghost-muted"
                            disabled={saving}
                            onClick={() => void removeDoc()}
                          >
                            <Trash2Icon />
                            <T>Delete</T>
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                    <ChatMarkdown text={activeDoc.content} cwd={undefined} />
                  </div>
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                  <FileTextIcon className="size-8 text-muted-foreground/50" />
                  <p className="max-w-xs text-xs text-muted-foreground">
                    <T>
                      Long reports, meeting summaries, and plans written by this bot appear here so
                      chat stays crisp.
                    </T>
                  </p>
                  {canEdit ? (
                    <Button size="sm" variant="outline" onClick={startNewDoc}>
                      <PlusIcon />
                      <T>New document</T>
                    </Button>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </DialogPanel>

        <DialogFooter>
          <DialogClose render={<Button size="sm" variant="outline" />}>
            <T>Close</T>
          </DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

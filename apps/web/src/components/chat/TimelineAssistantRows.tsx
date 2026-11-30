import { shouldPreserveAssistantLineBreaks } from "@t3tools/shared/assistantInsights";
import { MessageId, type TurnItemId } from "@t3tools/contracts";
import { canForkProjectedAssistantItem } from "@t3tools/client-runtime/state/thread-workflows";
import { agentWorkingDirectories } from "@t3tools/client-runtime/workspace-basename-lookup";
import { T, useGT, useMessages } from "gt-react";
import { use, useState } from "react";
import { type ChatMessage } from "../../types";
import ChatMarkdown from "../ChatMarkdown";
import { GitForkIcon, ReplyIcon } from "lucide-react";
import {
  captureAssistantElementCitation,
  captureAssistantMessageOpening,
} from "~/lib/assistantTextSelection";
import { responseContextRecord } from "~/lib/composerContextRecords";
import { Button } from "../ui/button";
import { ProposedPlanCard } from "./ProposedPlanCard";
import { HtmlRenderFrame } from "./HtmlRenderFrame";
import { McpAppFrame } from "./McpAppFrame";
import { readResponseSubagents, useAssistantMessageText } from "../../state/entities";
import { MessageCopyButton } from "./MessageCopyButton";
import { AssistantCitationSource } from "./AssistantCitationSource";
import { resolveAssistantMessageCopyState } from "./MessagesTimeline.logic";
import { cn } from "~/lib/utils";
import { formatChatTimestampTooltip, formatDayAwareTimestamp } from "../../timestampFormat";
import { readThreadTurnItems } from "../../state/entities";
import { useV2ItemSupport } from "../../state/v2ItemSupport";
import { TimelineRowCtx, TimelineRowActivityCtx, type TimelineRow } from "./timelineRowContext";
import { MESSAGE_HEADING_LEVEL, MessageAuthorHeading } from "./TimelineRowParts";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { BotAvatar } from "../bots/BotStatusLine";
import { botReplyBubbleBlocks } from "../bots/bots.logic";

export function AssistantTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "message" }> }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  // The timeline holds a streaming message's row while only its text grows.
  const liveText = useAssistantMessageText(
    row.message.streaming ? ctx.threadRef : null,
    row.projectedItem?.item.id,
  );
  const text = liveText ?? row.message.text;
  const messageText =
    !row.message.streaming && !row.suppressEmptyResponse && text.trim().length === 0
      ? gt`(empty response)`
      : text;

  if (ctx.botCleanChat && ctx.bot) {
    if (!messageText.trim() && (row.message.streaming || row.suppressEmptyResponse)) {
      return null;
    }
    const bubbles = botReplyBubbleBlocks(messageText);
    const lastBubbleKey = bubbles[bubbles.length - 1]?.key;
    return (
      <div className="relative flex min-w-0 items-start gap-2.5 px-1 py-0.5">
        <BotAvatar
          name={ctx.bot.name}
          avatar={ctx.bot.avatar}
          seed={ctx.bot.id}
          paused={!ctx.bot.enabled}
          className="mt-0.5 size-7 rounded-xl"
        />
        <div className="min-w-0 max-w-[82%] sm:max-w-[76%]">
          <MessageAuthorHeading>{ctx.bot.name}</MessageAuthorHeading>
          <div data-thread-find-text="true">
            <AssistantCitationSource
              messageId={row.message.id}
              {...(ctx.threadRef ? { threadRef: ctx.threadRef } : {})}
              itemKey={row.id}
              request={ctx.citationRequest}
              listRef={ctx.listRef}
            >
              <div className="flex flex-col items-start gap-1.5">
                {bubbles.map((bubble) => {
                  const isLast = bubble.key === lastBubbleKey;
                  return (
                    <div
                      key={bubble.key}
                      data-bot-bubble-row=""
                      className="group/bubble flex max-w-full items-center gap-1"
                    >
                      <div
                        data-bot-bubble-body=""
                        className={cn(
                          "min-w-0 max-w-full overflow-x-auto rounded-2xl rounded-tl-md border border-border/60 bg-card px-3.5 py-2.5 text-foreground shadow-2xs dark:bg-muted/45",
                          !isLast && "rounded-bl-md",
                        )}
                      >
                        <ChatMarkdown
                          text={bubble.text}
                          renderInsights
                          previewMarkdownFences
                          cwd={ctx.markdownCwd}
                          agentDirectories={() =>
                            ctx.threadRef && row.projectedItem
                              ? agentWorkingDirectories(
                                  readThreadTurnItems(ctx.threadRef),
                                  row.projectedItem,
                                )
                              : []
                          }
                          threadRef={ctx.threadRef ?? undefined}
                          isStreaming={Boolean(row.message.streaming) && isLast}
                          streamingId={`${row.message.id}:${bubble.key}`}
                          lineBreaks={shouldPreserveAssistantLineBreaks(bubble.text)}
                          skills={ctx.skills}
                          headingLevelOffset={MESSAGE_HEADING_LEVEL}
                          onUseArtifactTemplate={ctx.onUseArtifactTemplate}
                          onRunShellCommand={ctx.onRunShellCommand}
                          onImageExpand={ctx.onImageExpand}
                        />
                      </div>
                      {!row.message.streaming && row.projectedItem ? (
                        <BotBubbleQuoteButton
                          messageId={row.message.id}
                          itemId={row.projectedItem.sourceItemId}
                          bubbleText={bubble.text}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </AssistantCitationSource>
          </div>
          {!row.showAssistantMeta && row.projectedItem?.item.status === "interrupted" ? (
            <div className="mt-1.5 flex">
              <AssistantStatusBadge status="interrupted" />
            </div>
          ) : null}
          {row.showAssistantMeta ? (
            <AssistantMessageMeta
              className="mt-1.5"
              projectedItem={row.projectedItem}
              message={row.message}
              showCopyButton={row.showAssistantCopyButton}
              copyStreaming={row.assistantCopyStreaming}
            />
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="relative min-w-0 px-1 py-0.5">
        <MessageAuthorHeading>T3 Code</MessageAuthorHeading>
        <div data-thread-find-text="true">
          <AssistantCitationSource
            messageId={row.message.id}
            {...(ctx.threadRef ? { threadRef: ctx.threadRef } : {})}
            itemKey={row.id}
            request={ctx.citationRequest}
            listRef={ctx.listRef}
          >
            <ChatMarkdown
              text={messageText}
              renderInsights
              previewMarkdownFences
              cwd={ctx.markdownCwd}
              agentDirectories={() =>
                ctx.threadRef && row.projectedItem
                  ? agentWorkingDirectories(readThreadTurnItems(ctx.threadRef), row.projectedItem)
                  : []
              }
              threadRef={ctx.threadRef ?? undefined}
              isStreaming={Boolean(row.message.streaming)}
              streamingId={row.message.id}
              lineBreaks={shouldPreserveAssistantLineBreaks(messageText)}
              skills={ctx.skills}
              headingLevelOffset={MESSAGE_HEADING_LEVEL}
              onUseArtifactTemplate={ctx.onUseArtifactTemplate}
              onRunShellCommand={ctx.onRunShellCommand}
              onImageExpand={ctx.onImageExpand}
            />
          </AssistantCitationSource>
        </div>
        {!row.showAssistantMeta && row.projectedItem?.item.status === "interrupted" ? (
          <div className="mt-1.5 flex">
            <AssistantStatusBadge status="interrupted" />
          </div>
        ) : null}
        {row.showAssistantMeta ? (
          <AssistantMessageMeta
            className="mt-1.5"
            projectedItem={row.projectedItem}
            message={row.message}
            showCopyButton={row.showAssistantCopyButton}
            copyStreaming={row.assistantCopyStreaming}
          />
        ) : null}
      </div>
    </>
  );
}

/** Text an agent sent with `send_to_user`, shown as its own words. */
export function SentMessageTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "sent-message" }>;
}) {
  const ctx = use(TimelineRowCtx);

  if (ctx.botCleanChat && ctx.bot) {
    const bubbles = botReplyBubbleBlocks(row.text);
    const lastBubbleKey = bubbles[bubbles.length - 1]?.key;
    return (
      <div className="flex min-w-0 items-start gap-2.5 px-1 py-0.5">
        <BotAvatar
          name={ctx.bot.name}
          avatar={ctx.bot.avatar}
          seed={ctx.bot.id}
          paused={!ctx.bot.enabled}
          className="mt-0.5 size-7 rounded-xl"
        />
        <div className="min-w-0 max-w-[82%] sm:max-w-[76%]">
          <MessageAuthorHeading>{ctx.bot.name}</MessageAuthorHeading>
          <AssistantCitationSource
            messageId={MessageId.make(row.id)}
            {...(ctx.threadRef ? { threadRef: ctx.threadRef } : {})}
            itemKey={row.id}
            request={ctx.citationRequest}
            listRef={ctx.listRef}
          >
            <div className="flex flex-col items-start gap-1.5">
              {bubbles.map((bubble) => (
                <div
                  key={bubble.key}
                  className={cn(
                    "min-w-0 max-w-full overflow-x-auto rounded-2xl rounded-tl-md border border-border/60 bg-card px-3.5 py-2.5 text-foreground shadow-2xs dark:bg-muted/45",
                    bubble.key !== lastBubbleKey && "rounded-bl-md",
                  )}
                >
                  <ChatMarkdown
                    text={bubble.text}
                    previewMarkdownFences
                    cwd={ctx.markdownCwd}
                    threadRef={ctx.threadRef ?? undefined}
                    lineBreaks={shouldPreserveAssistantLineBreaks(bubble.text)}
                    skills={ctx.skills}
                    headingLevelOffset={MESSAGE_HEADING_LEVEL}
                    onUseArtifactTemplate={ctx.onUseArtifactTemplate}
                    onRunShellCommand={ctx.onRunShellCommand}
                    onImageExpand={ctx.onImageExpand}
                  />
                </div>
              ))}
            </div>
          </AssistantCitationSource>
        </div>
      </div>
    );
  }

  return (
    <div className="min-w-0 px-1 py-0.5">
      <MessageAuthorHeading>T3 Code</MessageAuthorHeading>
      {/* Sent messages have no message id; citations name their turn item instead. */}
      <AssistantCitationSource
        messageId={MessageId.make(row.id)}
        {...(ctx.threadRef ? { threadRef: ctx.threadRef } : {})}
        itemKey={row.id}
        request={ctx.citationRequest}
        listRef={ctx.listRef}
      >
        <ChatMarkdown
          text={row.text}
          previewMarkdownFences
          cwd={ctx.markdownCwd}
          threadRef={ctx.threadRef ?? undefined}
          lineBreaks={shouldPreserveAssistantLineBreaks(row.text)}
          skills={ctx.skills}
          headingLevelOffset={MESSAGE_HEADING_LEVEL}
          onUseArtifactTemplate={ctx.onUseArtifactTemplate}
          onRunShellCommand={ctx.onRunShellCommand}
          onImageExpand={ctx.onImageExpand}
        />
      </AssistantCitationSource>
    </div>
  );
}

function AssistantForkButton({
  projectedItem,
}: {
  readonly projectedItem: NonNullable<Extract<TimelineRow, { kind: "message" }>["projectedItem"]>;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const [busy, setBusy] = useState(false);
  const support = useV2ItemSupport({
    environmentId: ctx.activeThreadEnvironmentId,
    sourceThreadId: projectedItem.sourceThreadId,
    sourceItemId: projectedItem.sourceItemId,
  });
  const canFork = canForkProjectedAssistantItem({
    projectedItem,
    capabilities: support.providerSession?.capabilities,
  });

  const onForkFromRun = ctx.onForkFromRun;
  if (!canFork || onForkFromRun === undefined || projectedItem.item.runId === null) return null;
  const runId = projectedItem.item.runId;

  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void onForkFromRun({ sourceThreadId: projectedItem.sourceThreadId, runId }).finally(
              () => setBusy(false),
            );
          }}
          aria-label={gt`Fork from this response`}
        />
      }
      label={
        <>
          <T>Fork from this response</T>
        </>
      }
    >
      <GitForkIcon className={cn("size-3", busy && "animate-pulse")} />
    </SharedTooltipTrigger>
  );
}

export function AssistantMetaTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "assistant-meta" }>;
}) {
  const ctx = use(TimelineRowCtx);
  return (
    <div className={cn("px-1", ctx.botCleanChat && ctx.bot && "pl-10")}>
      <AssistantMessageMeta
        className="mt-0.5"
        projectedItem={row.projectedItem}
        message={row.message}
        showCopyButton={row.showAssistantCopyButton}
        copyStreaming={row.assistantCopyStreaming}
        alwaysVisible
      />
    </div>
  );
}

function AssistantMessageMeta({
  className,
  projectedItem,
  message,
  showCopyButton,
  copyStreaming,
  alwaysVisible = false,
}: {
  className?: string;
  projectedItem?: Extract<TimelineRow, { kind: "message" }>["projectedItem"];
  message: ChatMessage;
  showCopyButton: boolean;
  copyStreaming: boolean;
  alwaysVisible?: boolean;
}) {
  const ctx = use(TimelineRowCtx);
  const m = useMessages();

  return (
    <div
      className={cn(
        "flex items-center gap-2 text-xs tabular-nums transition-opacity duration-200",
        alwaysVisible
          ? "opacity-100"
          : "opacity-0 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/assistant:opacity-100",
        className,
      )}
    >
      {projectedItem && projectedItem.item.status !== "completed" ? (
        <AssistantStatusBadge status={projectedItem.item.status} />
      ) : null}
      <AssistantCopyButton
        message={message}
        showCopyButton={showCopyButton}
        streaming={copyStreaming}
      />
      {projectedItem?.item.type === "assistant_message" ? (
        <AssistantForkButton projectedItem={projectedItem} />
      ) : null}
      {!message.streaming && projectedItem ? (
        <AssistantReplyButton message={message} itemId={projectedItem.sourceItemId} />
      ) : null}
      {!message.streaming && (
        <SharedTooltipTrigger
          render={<p className="text-muted-foreground text-xs tabular-nums" />}
          label={formatChatTimestampTooltip(message.updatedAt, ctx.timestampFormat, m)}
        >
          {formatDayAwareTimestamp(message.updatedAt, ctx.timestampFormat, undefined, undefined, m)}
        </SharedTooltipTrigger>
      )}
    </div>
  );
}

function BotBubbleQuoteButton({
  messageId,
  itemId,
  bubbleText,
}: {
  messageId: MessageId;
  itemId: TurnItemId;
  bubbleText: string;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const { threadRef, onReplyToResponse } = ctx;
  if (!threadRef || !onReplyToResponse || !bubbleText.trim()) return null;

  const quote = (button: HTMLButtonElement) => {
    const source = button.closest<HTMLElement>("[data-assistant-citation-source]");
    const bubbleBody =
      button
        .closest<HTMLElement>("[data-bot-bubble-row]")
        ?.querySelector<HTMLElement>("[data-bot-bubble-body]") ?? null;
    const selector = captureAssistantElementCitation(source, bubbleBody, bubbleText);
    if (!selector) return;
    onReplyToResponse(
      responseContextRecord({
        citation: { version: 1, ...threadRef, messageId, ...selector },
        itemId,
        subagents: readResponseSubagents(threadRef, itemId),
      }),
    );
  };

  return (
    <div className="shrink-0 opacity-0 transition-opacity duration-150 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/bubble:opacity-100">
      <SharedTooltipTrigger
        render={
          <Button
            type="button"
            size="xs"
            variant="ghost-muted"
            onClick={(event) => quote(event.currentTarget)}
            aria-label={gt("Quote this message")}
          />
        }
        label={
          <>
            <T>Quote this message</T>
          </>
        }
      >
        <ReplyIcon className="size-3.5" />
      </SharedTooltipTrigger>
    </div>
  );
}

function AssistantReplyButton({ message, itemId }: { message: ChatMessage; itemId: TurnItemId }) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const { threadRef, onReplyToResponse } = ctx;
  if (!threadRef || !onReplyToResponse || !message.text.trim()) return null;

  const reply = () => {
    // The meta row can sit below trailing tool rows, so the message may be virtualized away.
    const source = [
      ...document.querySelectorAll<HTMLElement>("[data-assistant-citation-source]"),
    ].find(
      (element) =>
        element.dataset.assistantCitationSource === message.id &&
        element.dataset.assistantCitationThread === threadRef.threadId &&
        element.dataset.assistantCitationEnvironment === threadRef.environmentId,
    );
    const opening = captureAssistantMessageOpening(source ?? null, message.text);
    if (!opening) return;
    onReplyToResponse(
      responseContextRecord({
        citation: { version: 1, ...threadRef, messageId: message.id, ...opening },
        itemId,
        subagents: readResponseSubagents(threadRef, itemId),
      }),
    );
  };

  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="xs"
          variant="ghost-muted"
          onClick={reply}
          aria-label={gt`Reply to this response`}
        />
      }
      label={
        <>
          <T>Reply to this response</T>
        </>
      }
    >
      <ReplyIcon className="size-3" />
    </SharedTooltipTrigger>
  );
}

function AssistantStatusBadge({ status }: { status: string }) {
  return (
    <span className="rounded-full border border-border/70 px-1.5 py-0.5 font-mono text-3xs text-muted-foreground">
      {status}
    </span>
  );
}

function AssistantCopyButton({
  message,
  showCopyButton,
  streaming,
}: {
  message: ChatMessage;
  showCopyButton: boolean;
  streaming: boolean;
}) {
  const assistantCopyState = resolveAssistantMessageCopyState({
    text: message.text ?? null,
    showCopyButton,
    streaming,
  });

  if (!assistantCopyState.visible) {
    return null;
  }

  return <MessageCopyButton text={assistantCopyState.text ?? ""} variant="ghost" />;
}

export function ProposedPlanTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "proposed-plan" }>;
}) {
  const ctx = use(TimelineRowCtx);

  return (
    <div className="min-w-0 px-1 py-0.5">
      <ProposedPlanCard
        planMarkdown={row.proposedPlan.planMarkdown}
        environmentId={ctx.activeThreadEnvironmentId}
        threadRef={ctx.threadRef ?? undefined}
        cwd={ctx.markdownCwd}
        workspaceRoot={ctx.workspaceRoot}
        findActive={ctx.findActive}
        citationSource={{
          messageId: MessageId.make(row.id),
          ...(ctx.threadRef ? { threadRef: ctx.threadRef } : {}),
          itemKey: row.id,
          request: ctx.citationRequest,
          listRef: ctx.listRef,
        }}
      />
    </div>
  );
}

export function HtmlRenderTimelineRow({
  row,
}: {
  row: Extract<TimelineRow, { kind: "html-render" }>;
}) {
  const ctx = use(TimelineRowCtx);
  const { onAppFullscreenChange } = ctx;
  const onFullscreenChange = (fullscreen: boolean) => onAppFullscreenChange(row.id, fullscreen);

  if (ctx.renderHtmlRender) {
    return <div className="min-w-0 px-1">{ctx.renderHtmlRender(row)}</div>;
  }
  return (
    <div className="html-preview-lane min-w-0 px-1">
      <HtmlRenderFrame
        key={row.htmlRender.attachmentId}
        environmentId={ctx.activeThreadEnvironmentId}
        htmlRender={row.htmlRender}
        threadRef={ctx.threadRef ?? undefined}
        onFullscreenChange={onFullscreenChange}
      />
    </div>
  );
}

export function McpAppTimelineRow({ row }: { row: Extract<TimelineRow, { kind: "mcp-app" }> }) {
  const ctx = use(TimelineRowCtx);
  const { awaitingUser } = use(TimelineRowActivityCtx);

  return (
    <div className="min-w-0 px-1">
      <McpAppFrame
        key={row.mcpApp.attachmentId}
        environmentId={ctx.activeThreadEnvironmentId}
        threadId={row.sourceThreadId}
        conversationThreadId={ctx.threadRef?.threadId ?? row.sourceThreadId}
        itemId={row.itemId}
        revision={row.revision}
        app={row.mcpApp}
        onSendMessage={ctx.onSendAppMessage}
        awaitingUser={awaitingUser}
        onFullscreenChange={(fullscreen) => ctx.onAppFullscreenChange(row.id, fullscreen)}
      />
    </div>
  );
}

import { failedTurnTool, type FailedTurnTool } from "../shared/failed-turn.ts";
import { formatServerText, isReferenceParam, type ServerText, type ServerTextParams } from "../shared/server-text.ts";
import { redactParams } from "../shared/redact.ts";
import { DRIVER_NOTICE } from "./drivers/driver-notices.ts";

/** The client translates by key and falls back to this English, which the row keeps for phones, exports and older clients. */
export const CHAT_NOTICE = {
  ...DRIVER_NOTICE,
  "chat.notice.agentPermission": "This action needs the {permission} permission.",
  "chat.notice.linkRefused": "Refused: what comes through a link cannot do this ({what}).",
  "chat.notice.linkInvited": "Link invitation sent: {from} may {why} to {to}. It holds once they say yes. To take it back, just ask me.",
  "chat.notice.linkAccepted": "Link accepted: {from} may {why} to {to}. To undo it, just ask me.",
  "chat.notice.linkApproved": "Link approved: {from} may {why} to {to}. To undo it, just ask me.",
  "chat.notice.linkDeclined": "Link invitation refused: {from} to {to}.",
  "chat.notice.linkChanged": "Link changed: {from} may now {why} to {to}. To undo it, just ask me.",
  "chat.notice.linkSettings": "Link settings changed. Rounds per request: {rounds}. Between people's agents: {why}. To change them again, just ask me.",
  "chat.notice.linkPaused": "Link paused: {from} to {to}. To resume it, just ask me.",
  "chat.notice.linkResumed": "Link resumed: {from} may {why} to {to}. To undo it, just ask me.",
  "chat.notice.linkReads": "{from} can now also READ, through my answers: {why}. Nothing is written or sent. To stop it, just ask me.",
  "chat.notice.linkFiles": "{from} can now receive copies of these files of yours: {why}. To stop it, just ask me.",
  "chat.notice.linkBotFiles": "{from} can now receive copies of these files through this bot: {why}. To stop it, just ask me.",
  "chat.notice.linkMemory": "{from} can now also get answers that use what you told me. What I already answered stays in that conversation, even after you stop it. To stop it, just ask me.",
  "chat.notice.linkReadsToo": "{from} can now also READ, through my answers: {why}. To stop it, just ask me.",
  "chat.notice.linkWritesEvents": "Through my answers, {from} can now also have me create events on your main calendar, with no guests. To stop it, just ask me.",
  "chat.notice.linkWritesInvites": "Through my answers, {from} can now also have me create events on your main calendar and invite these addresses, who get an email: {to}. To stop it, just ask me.",
  "chat.notice.linkEventMade": "{from} had me create an event on your calendar: {why}. Guests who got an invitation: {count}.",
  "chat.notice.linkDeletesEvents": "Through my answers, {from} can now also have me delete events from your main calendar, one at a time, with no email to guests. To stop it, just ask me.",
  "chat.notice.linkDeletesMail": "Through my answers, {from} can now also have me move your emails to the trash, one at a time. Nothing is deleted for good. To stop it, just ask me.",
  "chat.notice.linkDeletedEvent": "{from} had me delete an event from your calendar (id {why}). To stop it, just ask me.",
  "chat.notice.linkTrashedEmail": "{from} had me move an email to your trash (id {why}). To stop it, just ask me.",
  "chat.notice.linkWrites": "Through my answers, {from} can now also have me {why}. Only to: {to}. To stop it, just ask me.",
  "chat.notice.linkSent": "{from} had me ask Gmail to send an email to {to}. Subject: {why}. To stop it, just ask me.",
  "chat.notice.linkDrafted": "{from} had me ask Gmail to create a draft to {to}. Subject: {why}. To stop it, just ask me.",
  "chat.notice.linkEnded": "Link undone: {from} to {to}.",
  "chat.notice.linkNews": "{text}",
  "chat.notice.part.linkAsk": "send questions",
  "chat.notice.part.linkWork": "send work",
  "chat.notice.part.linkNotify": "send notices",
  "chat.notice.part.linkAskWork": "send questions and work",
  "chat.notice.part.linkAskNotify": "send questions and notices",
  "chat.notice.part.linkWorkNotify": "send work and notices",
  "chat.notice.part.linkAll": "send questions, work and notices",
  "chat.notice.part.linkReadsCalendar": "your Google Calendar, every calendar you see there",
  "chat.notice.part.linkReadsMail": "your Gmail, messages and drafts",
  "chat.notice.part.linkReadsBoth": "your Google Calendar, every calendar you see there, and your Gmail, messages and drafts",
  "chat.notice.part.linkWritesDraft": "create drafts in your Gmail",
  "chat.notice.part.linkWritesSend": "send email in your name",
  "chat.notice.part.linkWritesBoth": "create drafts in your Gmail and send email in your name",
  "chat.notice.part.linkPolicyOwners": "the two owners agree",
  "chat.notice.part.linkPolicyAdmin": "an admin also approves",
  "chat.notice.part.linkPolicyNobody": "nobody may link them",
  "chat.notice.restartInterrupted": "turn interrupted — DmzBot restarted",
  "chat.notice.savedToThread": "Saved to this thread",
  "chat.notice.resumingAfterRestart": "Resuming after a restart",
  "chat.notice.imageRouteFallback": "The image model is unavailable, so this turn used the main model.",
  "chat.notice.cutOffByRestart": "{name} was cut off by a restart; resuming",
  "chat.notice.stalled": "no activity for {minutes} minutes — the turn was stopped",
  "chat.notice.providerNotReleased": "This provider's internal address is not released. Someone who manages the agents' internet access can release it in Settings → Security → Released internal addresses, under AI providers.",
  "chat.notice.spendLimit": "this installation has reached its monthly spend limit of {limit} — someone with Usage and limits can raise it under Settings → Spending",
  "chat.notice.stalledCommand": "the command `{command}` ran for {minutes} minutes without finishing and looks stuck — the turn was stopped",
  "chat.notice.unattendedTooLong": "this turn had nobody waiting on it and worked for {minutes} minutes, its limit — the turn was stopped",
  "chat.notice.unattendedRequests": "this turn had nobody waiting on it and made {count} requests to its AI, its limit — the turn was stopped",
  "chat.notice.unattendedDenied": "this turn had nobody waiting on it and {count} of its permission requests were denied or went unanswered — the turn was stopped",
  "chat.notice.engineExited": "the process running this turn's AI ended — the turn was stopped",
  "chat.notice.claudeRootFullAccess": "Claude Code refused to run with full access because DmzBot is running as root on your own server. Run it as a normal (non-root) user, or change this bot's access level to Ask for approval.",
  "chat.notice.followupInterrupted":
    "Queued follow-up interrupted by restart or restore — it may have already run. Review the result before sending it again.",
  "chat.notice.usageLimit": "This {provider} account has reached its usage limit{detail}. Wait for it to reset, or switch this bot to another AI.",
  "chat.notice.claudeExtraUsage":
    "Claude refused this turn because this model runs on extra usage for your account, and those credits are used up. Your plan's own usage is not affected: switch this bot to a model your plan includes, or add extra usage in your Claude account.",
  "chat.notice.claudeLimitResets": "This Claude account has reached its {limit}, which resets {resets}. Until then, {meanwhile}.",
  "chat.notice.claudeLimitSaid": "This Claude account has reached its {limit} (Claude says: \"{said}\"). For now, {meanwhile}.",
  "chat.notice.claudeLimit": "This Claude account has reached its {limit}. For now, {meanwhile}.",
  "chat.notice.part.fiveHourLimit": "5-hour limit",
  "chat.notice.part.weeklyLimit": "weekly limit",
  "chat.notice.part.weeklyOpusLimit": "weekly Opus limit",
  "chat.notice.part.weeklySonnetLimit": "weekly Sonnet limit",
  "chat.notice.part.usageLimit": "usage limit",
  "chat.notice.part.chooseModel": "choose another model for this bot",
  "chat.notice.part.switchAccount": "switch this bot to another AI or Claude account",
  "chat.notice.acpRestarted": "{provider} was restarted because a session sharing its process ignored Stop",
  "chat.notice.acpStopFailed": "{provider} ignored Stop and its process could not be ended",
  "chat.notice.toolCount": "{provider} refused this turn because this model takes at most {limit} tools and this bot offers more, even with its tool lists trimmed, so nothing ran. Turn off some of this bot's apps or MCP servers, or switch the bot to another model.",
  "chat.notice.toolCountUnknown": "{provider} refused this turn because this model takes at most a limited number of tools and this bot offers more, even with its tool lists trimmed, so nothing ran. Turn off some of this bot's apps or MCP servers, or switch the bot to another model.",
  "chat.notice.imageContent": "{provider} refused this turn as an invalid request because this model reads text only and this conversation carries an image — one attached in chat or read by a tool — so every message fails the same way. Switch this bot to a model that can see images, or start a new conversation.",
  "chat.notice.modelNoRoute": "{provider} can't use the model {model} here, so choose another model for this bot.",
  "chat.notice.modelNoRouteUnnamed": "{provider} can't use this bot's model here, so choose another model for this bot.",
  "chat.notice.goalRetry": "{name}'s turn did not settle ({why}) — retrying once.",
  "chat.notice.part.providerFailed": "provider failed",
  "chat.notice.part.dispatchFailed": "dispatch failed",
  "chat.notice.part.goalStalled": "stalled",
  "chat.notice.part.goalTimedOut": "timed out",
  "chat.notice.goalWaiting": "{name} is finishing what it is doing. This goal will continue when it is free.",
  "chat.notice.goalBusyOne": "{name} stayed busy for {minutes} minute",
  "chat.notice.goalBusyMany": "{name} stayed busy for {minutes} minutes",
  "chat.notice.goalBusyOneAgain": "{name} stayed busy for {minutes} minute — send the goal again when they are free.",
  "chat.notice.goalBusyManyAgain": "{name} stayed busy for {minutes} minutes — send the goal again when they are free.",
  "chat.notice.goalWorking": "{name} is working on turn {turn} of {max}.",
  "chat.notice.goalEnded": "The goal run ended before the bot reported an outcome.",
  "chat.notice.approve": "Approve: {what}",
  "chat.notice.eventsRefused": "{name} refuses new events until you answer: {question}",
  "chat.notice.exportedGoal.working": "{before}[Goal: working]{content}",
  "chat.notice.exportedGoal.completed": "{before}[Goal: completed]{content}",
  "chat.notice.exportedGoal.needs-input": "{before}[Goal: needs-input]{content}",
  "chat.notice.exportedGoal.blocked": "{before}[Goal: blocked]{content}",
  "chat.notice.exportedGoal.limit-reached": "{before}[Goal: limit-reached]{content}",
  "chat.notice.exportedGoal.paused": "{before}[Goal: paused]{content}",
  "chat.notice.exportedGoal.stopped": "{before}[Goal: stopped]{content}",
  "chat.notice.exportedGoal.failed": "{before}[Goal: failed]{content}",
  "chat.notice.acpEmpty": "{provider} finished without replying.",
  "chat.notice.kimiSignInExpired": "Kimi's sign-in has expired. Sign in again in Settings → AI.",
  "chat.notice.acpEndedAfterTools": "{provider} thought right past the last tool, then finished the turn without a last reply. Ask it to continue or summarize what it did.",
  "chat.notice.acpToolCallFragment": "{provider}'s reply ended on a tool call it never ran, so the turn was not completed.",
  "chat.notice.acpNoReason": "{provider} stopped without saying why.",
  "chat.notice.acpNodeTooOld": "{provider} needs Node.js {needed} or newer, but this computer has Node.js {found}. Update Node.js from nodejs.org, then send your message again.",
  "chat.notice.acpMcpAppsFailed": "Connected apps couldn't be set up, so {provider} couldn't start this reply. Try again, or switch this bot to another AI.",
  "chat.notice.acpMcpServerFailed": "The \"{server}\" MCP server couldn't be set up, so {provider} couldn't start this reply. Try again, or switch this bot to another AI.",
  "chat.notice.stop.refusal": "{provider} refused to go on with this request (stop reason: {reason}). Try again, reword the request, or switch this bot to another AI.",
  "chat.notice.stop.refusalGeneric": "The AI refused to go on with this request (stop reason: {reason}). Try again, reword the request, or switch this bot to another AI.",
  "chat.notice.stop.maxTokens": "{provider}'s reply reached its maximum length before it finished (stop reason: {reason}). Ask it to continue, or ask for a shorter answer.",
  "chat.notice.stop.maxTokensGeneric": "The AI's reply reached its maximum length before it finished (stop reason: {reason}). Ask it to continue, or ask for a shorter answer.",
  "chat.notice.stop.maxRequests": "The turn made as many model requests as one turn may before it finished (stop reason: {reason}). Ask it to carry on from where it stopped, or split the task.",
  "chat.notice.unaskedStop": "The AI's request was cut off before it finished, and nobody stopped it (it said only \"{said}\"). Send the message again to try once more.",
  "chat.notice.piSessionSlow": "Pi is taking longer than usual to start this conversation's session. The turn goes on when Pi answers. Press Stop to cancel it.",
  "chat.notice.unreadMessage": "This turn ended before the model read a message sent while it ran. Send that message again.",
  "chat.notice.codexUnsupportedOne": "Codex could not run the tool {tools} (\"unsupported call\"): the AI provider sent the call back without the tool's app name, so it never reached the tool. Pick a model for this bot whose provider handles tool calls fully.",
  "chat.notice.codexUnsupportedMany": "Codex could not run the tools {tools} (\"unsupported call\"): the AI provider sent the call back without the tool's app name, so it never reached the tool. Pick a model for this bot whose provider handles tool calls fully.",
  "chat.notice.codexUnsupportedMore": "Codex could not run the tools {tools} and {count} more (\"unsupported call\"): the AI provider sent the call back without the tool's app name, so it never reached the tool. Pick a model for this bot whose provider handles tool calls fully.",

  "chat.notice.copilotAccountRefused": "GitHub Copilot refused this request for the signed-in account. Check its Copilot plan and premium request allowance, then try again.",
  "chat.notice.commandCodeAccountRefused": "Command Code refused this request for the signed-in account. Check its plan and credits on commandcode.ai, then try again.",
  "chat.notice.kiroAccountRefused": "Kiro refused this request for the signed-in account. Check its Kiro plan and credits, then try again.",
  "chat.notice.devinAccountRefused": "Devin refused this request for the signed-in account. Check its Devin plan and credits, then try again.",
  "chat.notice.acpQuietUsageLimit": "{name} reached a usage limit{said} and is waiting it out without replying, so this turn was stopped.",
  "chat.notice.acpQuietStuck": "{name} sent nothing for {quiet} with no tool running, no open request to its model and no CPU use, so the turn was stopped as stuck. Send the message again to retry.",
  "chat.notice.acpQuietConnectionOpen": "{name} has sent nothing for {quiet} but still has a connection open: it may be waiting on its model, a timer or a background command.",
  "chat.notice.acpQuietConnectionOpenStop": "{name} has sent nothing for {quiet} but still has a connection open: it may be waiting on its model, a timer or a background command; with no tool or question active, the turn may stop after {stop} of silence.",
  "chat.notice.acpModelRequestFailed": "{name}'s model request failed: \"{message}\" {name} may retry or stop; no reply for {quiet} so far.",
  "chat.notice.acpModelFallback": "{displayName} no longer offers {wanted}, so this conversation uses {fallback}. Choose another model for this bot to stop seeing this.",
  "chat.notice.codexActionMayHaveRun": "{message} A tool action may have run. Check its effects before trying again.",
  "chat.notice.modelServerStoppedAnswering": "The model server at {host} stopped answering, so the reply was stopped.",
  "chat.notice.piModelNotConfirmed": "Pi did not confirm the selected model",
  "chat.notice.waitingApprovalElsewhere": "Waiting on your approval in @{name}",
  "chat.notice.waitingAnswerElsewhere": "Waiting on your answer in @{name}",
  "chat.notice.teammateNeedsInput": "{name} needs your input: {question}",
  "chat.notice.askedMe": "{bot} asked me: {title}",
  "chat.notice.askedMeTimes": "{bot} asked me {count} times: {title}",
  "chat.notice.waitingPasswordElsewhere": "Waiting on your {label} in @{name}",
  "chat.notice.waitingSignInElsewhere": "Waiting on you to sign in to {label} in @{name}",
  "chat.notice.waitingConnectElsewhere": "Waiting on you to connect {label} in @{name}",
  "chat.notice.waitingReviewElsewhere": "Waiting on your review in @{name}",
  "chat.notice.relayCouldNotContinue": "this conversation could not carry on — {error}",
  "chat.notice.engineSignedOut": "{name} is signed out.",
  "chat.notice.signedOutBackup": "{engine} is signed out on this computer, so {bot} is using {backup} meanwhile. Sign in again in Settings → AI to keep using {engine}.",
  "chat.notice.signedOutAgain": "{engine} is signed out on this computer. Sign in again in Settings → AI to keep using it.",
  "chat.notice.signedOutStuckOne": "{engine} is signed out on this computer. Sign in again in Settings → AI to keep using it. Until then {bots} can't run: it has no backup.",
  "chat.notice.signedOutStuck": "{engine} is signed out on this computer. Sign in again in Settings → AI to keep using it. Until then {bots} can't run: they have no backup.",
  "chat.notice.signedOutStuckMore": "{engine} is signed out on this computer. Sign in again in Settings → AI to keep using it. Until then {bots} and {count} more can't run: they have no backup.",
  "chat.notice.tokenRefusedBackup": "The provider refused the token of {engine}, so {bot} is using {backup} meanwhile. Replace the token in Settings → AI to keep using {engine}.",
  "chat.notice.tokenRefusedAgain": "The provider refused the token of {engine}. Replace it in Settings → AI to keep using it.",
  "chat.notice.tokenRefusedStuckOne": "The provider refused the token of {engine}. Replace it in Settings → AI to keep using it. Until then {bots} can't run: it has no backup.",
  "chat.notice.tokenRefusedStuck": "The provider refused the token of {engine}. Replace it in Settings → AI to keep using it. Until then {bots} can't run: they have no backup.",
  "chat.notice.tokenRefusedStuckMore": "The provider refused the token of {engine}. Replace it in Settings → AI to keep using it. Until then {bots} and {count} more can't run: they have no backup.",
  "chat.notice.engineTokenRefused": "The provider refused the token of {name}. Replace it in Settings → AI.",
  "chat.notice.engineOwnSignIn": "{name} runs on each person's own Claude subscription here. Sign in with your own Claude account in Settings → AI, or ask an admin to connect a Claude API key.",
  "chat.notice.engineOwnSignInShared": "Team chats can't use a personal Claude plan. Add a Claude API key for the team, or chat with this bot privately.",
  "chat.notice.failoverSignedInAgain": "{engine} is signed in again, so this conversation is back on {engine}.",
  "chat.notice.failoverSignedOut": "{from} is signed out, so {to} took over.",
  "chat.notice.signedInAgain": "{engine} is signed in again.",
  "chat.notice.backupCardWaiting": "switched to {name}. Your request waits on a card above and continues on {name} once you act on it.",
  "chat.notice.backupRequestUnderWay": "switched to {name}. Your request is still under way here and continues on {name}.",
  "chat.notice.backupConversationBusy": "switched to {name}. This conversation is working, so your message was not sent again.",
  "chat.notice.backupQuestionWaiting": "switched to {name}. A teammate's question is waiting for your answer in this conversation, so your message was not sent again. Answer it, then send your message again.",
  "chat.notice.backupMessageMissing": "switched to {name}, but your message could not be found to send again. Send it again.",
  "chat.notice.backupAlreadyRan": "switched to {name}. Part of your request had already run, so it was not sent again. Send what is still to do.",
  "chat.notice.backupContinuingLimit": "continuing on {name} after hitting the usage limit",
  "chat.notice.backupContinuingSignedOut": "continuing on {name} while {engine} is signed out",
  "chat.notice.backupCouldNotContinue": "could not continue on {name}: {error}",
  "chat.notice.waitDone.urlContains": "{label}: done. {url} now says “{text}”.",
  "chat.notice.waitDone.urlMissing": "{label}: done. {url} no longer says “{text}”.",
  "chat.notice.waitDone.fileExists": "{label}: done. {path} is there now.",
  "chat.notice.waitDone.fileMissing": "{label}: done. {path} is gone.",
  "chat.notice.waitDone.fileChanged": "{label}: done. {path} changed.",
  "chat.notice.waitDone.processRunning": "{label}: done. {process} is running.",
  "chat.notice.waitDone.processGone": "{label}: done. {process} stopped.",
  "chat.notice.waitDone.botIdle": "{label}: done. {botName} finished.",
  "chat.notice.waitBotGone": "Stopped waiting for {label}: {botName} no longer exists.",
  "chat.notice.waitFollowUpLost": "{label}: its follow-up could not be started, so the work did not run.",
  "chat.notice.waitExpiredOne": "Stopped waiting for {label} after {hours} hour.",
  "chat.notice.waitExpiredMany": "Stopped waiting for {label} after {hours} hours.",
  "chat.notice.memoryReclaimedBrowser": "Ran out of room, so I closed the browser to keep everything else running.",
  "chat.notice.memoryReclaimedTask": "Ran out of room, so I stopped this task to keep everything else running.",
  "chat.notice.botMemoryCap":
    "{bot} used more memory than this computer allows for one bot ({used} MB of {cap} MB) while memory was running short, so I stopped this task to keep the other bots running. Send the message again to start over; if it keeps happening, give this task less to do at once, or give this computer more memory.",
  "chat.notice.memoryReclaimedBrowserDetail": "Ran out of room, so I closed the browser to keep everything else running. ({detail})",
  "chat.notice.memoryReclaimedTaskDetail": "Ran out of room, so I stopped this task to keep everything else running. ({detail})",
  "chat.notice.memoryReclaimedOnly": "Ran out of room, so I stopped this task to keep everything here from freezing.",
  "chat.notice.memoryReclaimedOnlyDetail": "Ran out of room, so I stopped this task to keep everything here from freezing. ({detail})",
  "chat.notice.outOfProcesses": "There is no room to start another program ({code}), so this task could not run. Nothing was sent to the AI. It starts again by itself when there is room.",
} as const;

export type ChatNoticeKey = keyof typeof CHAT_NOTICE;

export function chatNotice(key: ChatNoticeKey, params?: ServerTextParams): string {
  const words = params && Object.fromEntries(Object.entries(params).map(([name, value]) =>
    [name, isReferenceParam(name, value) && Object.hasOwn(CHAT_NOTICE, value) ? CHAT_NOTICE[value as ChatNoticeKey] : value]));
  return formatServerText(CHAT_NOTICE[key], words);
}

export function noticeLine<Key extends ChatNoticeKey, Params extends ServerTextParams = ServerTextParams>(key: Key, params?: Params) {
  const safe = params && redactParams(params);
  return { text: chatNotice(key, safe), textCode: key, ...(safe ? { textParams: safe } : {}) };
}

export function runtimeNoticeTool(event: { message: string; text?: ServerText }) {
  return { name: `notice: ${event.message.slice(0, 240)}`, ok: true,
    ...(event.text ? { nameCode: event.text.key, ...(event.text.params ? { nameParams: redactParams(event.text.params) } : {}) } : {}) };
}

export function noticeSummary<Params extends ServerTextParams = ServerTextParams>(key: ChatNoticeKey, params?: Params) {
  const line = noticeLine(key, params);
  return { summary: line.text, summaryCode: key, ...(line.textParams ? { summaryParams: line.textParams } : {}) };
}

export function noticeFailure(key: ChatNoticeKey, params?: ServerTextParams): { message: string; text: ServerText } {
  const line = noticeLine(key, params);
  return { message: line.text, text: { key, ...(line.textParams ? { params: line.textParams } : {}) } };
}

export function noticeTool<T extends object>(
  key: ChatNoticeKey,
  params: ServerTextParams | undefined,
  extra: T,
): T & { name: string; nameCode: ChatNoticeKey; nameParams?: ServerTextParams } {
  const safe = params && redactParams(params);
  return { ...extra, name: chatNotice(key, safe), nameCode: key, ...(safe ? { nameParams: safe } : {}) };
}

export function failedNoticeTool(key: ChatNoticeKey, params?: ServerTextParams): FailedTurnTool {
  const safe = params && redactParams(params);
  return failedTurnTool(chatNotice(key, safe), { text: { key, ...(safe ? { params: safe } : {}) } });
}

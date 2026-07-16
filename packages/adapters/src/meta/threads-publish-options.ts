export const THREADS_REPLY_CONTROLS = [
  "everyone",
  "accounts_you_follow",
  "mentioned_only",
  "parent_post_author_only",
  "followers_only"
] as const;

export type ThreadsReplyControl = (typeof THREADS_REPLY_CONTROLS)[number];

export interface ThreadsTextAttachment {
  plaintext: string;
  linkAttachmentUrl?: string;
  textWithStylingInfo?: Array<{
    offset: number;
    length: number;
    stylingInfo: string[];
  }>;
}

export interface ThreadsPublishExtras {
  topicTag?: string;
  replyControl?: ThreadsReplyControl;
  enableReplyApprovals?: boolean;
  textAttachment?: ThreadsTextAttachment;
}

const SUPPLEMENTAL_TEXT_MAX = 10_000;

export function isThreadsReplyControl(value: string): value is ThreadsReplyControl {
  return (THREADS_REPLY_CONTROLS as readonly string[]).includes(value);
}

export function parseThreadsPublishExtras(options?: Record<string, unknown>): ThreadsPublishExtras {
  if (!options) {
    return {};
  }

  const extras: ThreadsPublishExtras = {};

  if (typeof options.topicTag === "string" && options.topicTag.trim()) {
    extras.topicTag = options.topicTag.trim();
  }

  if (typeof options.replyControl === "string" && isThreadsReplyControl(options.replyControl)) {
    extras.replyControl = options.replyControl;
  }

  if (options.enableReplyApprovals === true) {
    extras.enableReplyApprovals = true;
  }

  const supplemental = options.supplementalText ?? options.textAttachment;
  if (typeof supplemental === "string" && supplemental.trim()) {
    extras.textAttachment = { plaintext: supplemental.trim() };
  } else if (supplemental && typeof supplemental === "object") {
    const obj = supplemental as Record<string, unknown>;
    const plaintext =
      typeof obj.plaintext === "string"
        ? obj.plaintext
        : typeof obj.plainText === "string"
          ? obj.plainText
          : undefined;
    if (plaintext?.trim()) {
      const stylingRaw = obj.textWithStylingInfo ?? obj.text_with_styling_info;
      const textWithStylingInfo = Array.isArray(stylingRaw)
        ? stylingRaw
            .map((entry) => {
              if (!entry || typeof entry !== "object") {
                return null;
              }
              const row = entry as Record<string, unknown>;
              const offset = typeof row.offset === "number" ? row.offset : null;
              const length = typeof row.length === "number" ? row.length : null;
              const stylingInfoRaw = row.stylingInfo ?? row.styling_info;
              const stylingInfo = Array.isArray(stylingInfoRaw)
                ? stylingInfoRaw.filter((s): s is string => typeof s === "string")
                : [];
              if (offset == null || length == null || stylingInfo.length === 0) {
                return null;
              }
              return { offset, length, stylingInfo };
            })
            .filter((entry): entry is NonNullable<typeof entry> => entry != null)
        : undefined;

      extras.textAttachment = {
        plaintext: plaintext.trim(),
        linkAttachmentUrl:
          typeof obj.linkAttachmentUrl === "string"
            ? obj.linkAttachmentUrl
            : typeof obj.link_attachment_url === "string"
              ? obj.link_attachment_url
              : undefined,
        textWithStylingInfo
      };
    }
  }

  return extras;
}

export function validateThreadsPublishExtras(extras: ThreadsPublishExtras): string[] {
  const errors: string[] = [];

  if (extras.replyControl && !isThreadsReplyControl(extras.replyControl)) {
    errors.push(
      `Invalid replyControl. Allowed: ${THREADS_REPLY_CONTROLS.join(", ")}.`
    );
  }

  if (extras.textAttachment?.plaintext && extras.textAttachment.plaintext.length > SUPPLEMENTAL_TEXT_MAX) {
    errors.push(
      `Supplemental text exceeds Threads limit of ${SUPPLEMENTAL_TEXT_MAX} characters (length: ${extras.textAttachment.plaintext.length}).`
    );
  }

  return errors;
}

export function appendThreadsPublishExtras(
  params: Record<string, unknown>,
  extras: ThreadsPublishExtras
): void {
  if (extras.topicTag) {
    params.topic_tag = extras.topicTag;
  }
  if (extras.replyControl) {
    params.reply_control = extras.replyControl;
  }
  if (extras.enableReplyApprovals) {
    params.enable_reply_approvals = "true";
  }
  if (extras.textAttachment) {
    const payload: Record<string, unknown> = {
      plaintext: extras.textAttachment.plaintext
    };
    if (extras.textAttachment.linkAttachmentUrl) {
      payload.link_attachment_url = extras.textAttachment.linkAttachmentUrl;
    }
    if (extras.textAttachment.textWithStylingInfo?.length) {
      payload.text_with_styling_info = extras.textAttachment.textWithStylingInfo.map((entry) => ({
        offset: entry.offset,
        length: entry.length,
        styling_info: entry.stylingInfo
      }));
    }
    params.text_attachment = JSON.stringify(payload);
  }
}

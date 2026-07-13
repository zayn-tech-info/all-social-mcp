export type LinkedInMediaKind = "image" | "video";

const VIDEO_EXTENSIONS = [".mp4", ".mov", ".webm", ".mkv", ".m4v"];

export function inferLinkedInMediaKind(mediaUrl: string, contentType?: string | null): LinkedInMediaKind {
  const type = (contentType ?? "").toLowerCase();
  if (type.startsWith("video/")) {
    return "video";
  }
  if (type.startsWith("image/")) {
    return "image";
  }

  try {
    const pathname = new URL(mediaUrl).pathname.toLowerCase();
    if (VIDEO_EXTENSIONS.some((ext) => pathname.endsWith(ext))) {
      return "video";
    }
  } catch {
    // ignore invalid URL here; validatePost already checks HTTPS
  }

  return "image";
}

export function linkedInRecipeForKind(kind: LinkedInMediaKind): string {
  return kind === "video"
    ? "urn:li:digitalmediaRecipe:feedshare-video"
    : "urn:li:digitalmediaRecipe:feedshare-image";
}

export function linkedInShareCategoryForKind(kind: LinkedInMediaKind): "IMAGE" | "VIDEO" {
  return kind === "video" ? "VIDEO" : "IMAGE";
}

export async function registerLinkedInUpload(input: {
  token: string;
  ownerUrn: string;
  kind: LinkedInMediaKind;
}): Promise<{ asset: string; uploadUrl: string }> {
  const response = await fetch("https://api.linkedin.com/v2/assets?action=registerUpload", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.token}`,
      "Content-Type": "application/json",
      "X-Restli-Protocol-Version": "2.0.0"
    },
    body: JSON.stringify({
      registerUploadRequest: {
        recipes: [linkedInRecipeForKind(input.kind)],
        owner: input.ownerUrn,
        serviceRelationships: [
          {
            relationshipType: "OWNER",
            identifier: "urn:li:userGeneratedContent"
          }
        ]
      }
    })
  });

  if (!response.ok) {
    const errorText = await response.text();
    const err = new Error(`LinkedIn registerUpload failed: ${response.status} - ${errorText}`);
    if (response.status === 401 || response.status === 403) {
      (err as Error & { code?: string }).code = "AUTH_ERROR";
    } else if (response.status === 429) {
      (err as Error & { code?: string }).code = "RATE_LIMITED";
    } else {
      (err as Error & { code?: string }).code = "PUBLISH_EXECUTION_FAILED";
    }
    throw err;
  }

  const json = (await response.json()) as {
    value?: {
      asset?: string;
      uploadMechanism?: {
        "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"?: {
          uploadUrl?: string;
        };
      };
    };
  };

  const asset = json.value?.asset;
  const uploadUrl =
    json.value?.uploadMechanism?.["com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"]
      ?.uploadUrl;

  if (!asset || !uploadUrl) {
    const err = new Error("LinkedIn registerUpload response missing asset or uploadUrl.");
    (err as Error & { code?: string }).code = "PUBLISH_EXECUTION_FAILED";
    throw err;
  }

  return { asset, uploadUrl };
}

export async function fetchMediaBinary(mediaUrl: string): Promise<{
  bytes: ArrayBuffer;
  contentType: string | null;
  kind: LinkedInMediaKind;
}> {
  const response = await fetch(mediaUrl);
  if (!response.ok) {
    const err = new Error(`Failed to fetch LinkedIn media URL: ${response.status} ${mediaUrl}`);
    (err as Error & { code?: string }).code = "PUBLISH_EXECUTION_FAILED";
    throw err;
  }

  const contentType = response.headers.get("content-type");
  const bytes = await response.arrayBuffer();
  return {
    bytes,
    contentType,
    kind: inferLinkedInMediaKind(mediaUrl, contentType)
  };
}

export async function uploadLinkedInBinary(input: {
  token: string;
  uploadUrl: string;
  bytes: ArrayBuffer;
  contentType?: string | null;
}): Promise<void> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${input.token}`
  };
  if (input.contentType) {
    headers["Content-Type"] = input.contentType;
  }

  const response = await fetch(input.uploadUrl, {
    method: "PUT",
    headers,
    body: input.bytes
  });

  if (!response.ok) {
    const errorText = await response.text();
    const err = new Error(`LinkedIn media upload failed: ${response.status} - ${errorText}`);
    if (response.status === 401 || response.status === 403) {
      (err as Error & { code?: string }).code = "AUTH_ERROR";
    } else if (response.status === 429) {
      (err as Error & { code?: string }).code = "RATE_LIMITED";
    } else {
      (err as Error & { code?: string }).code = "PUBLISH_EXECUTION_FAILED";
    }
    throw err;
  }
}

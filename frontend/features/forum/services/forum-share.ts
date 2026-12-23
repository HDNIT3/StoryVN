interface ForumShareOptions {
  post: { _id: string; slug?: string; title: string };
  onShared: () => void;
  onFallback: () => void;
}

export async function triggerForumShare({ post, onShared, onFallback }: ForumShareOptions) {
  const data = {
    title: post.title,
    text: post.title,
    url: new URL(`/dien-dan/${post.slug || post._id}`, window.location.origin).href,
  };

  try {
    if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
      await navigator.share(data);
    } else {
      return onFallback();
    }
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return;
    return onFallback();
  }
  onShared();
}

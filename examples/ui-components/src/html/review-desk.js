import "calmlens/elements";

// Your server checks that the caller is a reviewer before it answers either request.
export function mountReviewDesk(container) {
  const queue = document.createElement("calmlens-review-queue");
  queue.load = async (cursor) => {
    const response = await fetch(`/api/reviews?${new URLSearchParams(cursor ? { cursor } : {})}`);
    if (!response.ok) throw new Error("We couldn't load the queue.");
    return response.json();
  };
  queue.onDecide = async (item, { decision, note }) => {
    const response = await fetch(`/api/reviews/${item.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, note }),
    });
    if (!response.ok) throw new Error("We couldn't save that decision. Try again.");
  };
  container.replaceChildren(queue);
}

// The settings page's Test connection and Import comments buttons.
(() => {
  const { ajaxUrl, nonce, i18n } = window.calmlensComments;
  const format = (template, ...values) => {
    let index = 0;
    return template.replace(/%(\d+\$)?[sd]/g, (_, position) =>
      String(values[position ? Number.parseInt(position, 10) - 1 : index++]),
    );
  };
  const post = async (action, fields = {}) => {
    const body = new URLSearchParams({ action, _ajax_nonce: nonce, ...fields });
    const response = await fetch(ajaxUrl, { method: "POST", credentials: "same-origin", body });
    const json = await response.json().catch(() => null);
    if (!json?.success)
      throw new Error(json?.data?.message || json?.data?.code || response.statusText);
    return json.data;
  };

  const test = document.getElementById("calmlens-test");
  const testResult = document.getElementById("calmlens-test-result");
  test?.addEventListener("click", async () => {
    test.disabled = true;
    testResult.textContent = i18n.testing;
    try {
      const { name } = await post("calmlens_comments_test");
      testResult.textContent = format(i18n.connected, name);
    } catch (error) {
      testResult.textContent = format(i18n.failed, error.message);
    } finally {
      test.disabled = false;
    }
  });

  const button = document.getElementById("calmlens-import");
  const result = document.getElementById("calmlens-import-result");
  const restart = document.getElementById("calmlens-import-restart");
  const classify = document.getElementById("calmlens-import-classify");
  button?.addEventListener("click", async () => {
    button.disabled = true;
    let first = true;
    try {
      for (;;) {
        const state = await post("calmlens_comments_import", {
          restart: first && restart.checked ? "1" : "",
          classify: classify.checked ? "1" : "",
        });
        first = false;
        if (state.status === "done") {
          result.textContent = format(i18n.done, state.imported, state.skipped, state.failed);
          break;
        }
        result.textContent = format(i18n.progress, state.offset, state.total);
      }
    } catch (error) {
      result.textContent = `${format(i18n.failed, error.message)} ${i18n.stopped}`;
    } finally {
      button.disabled = false;
      restart.checked = false;
    }
  });
})();

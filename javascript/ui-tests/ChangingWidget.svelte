<script>
  let { component: Widget, initial } = $props();
  let options = $state.raw(initial);
  let widget = $state();

  export function change(next) {
    options = next;
  }
  export function call(method, ...args) {
    return widget?.[method](...args);
  }
</script>

<Widget {...options} bind:this={widget} />

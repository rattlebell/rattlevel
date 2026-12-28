<script setup lang="ts">
defineProps<{ application: string }>();
</script>

<template>
  <h1>{{ application }} runs</h1>
  <p>This page is frontend/src/pages/Home.vue, and src/pages.rt gives it its props.</p>
</template>

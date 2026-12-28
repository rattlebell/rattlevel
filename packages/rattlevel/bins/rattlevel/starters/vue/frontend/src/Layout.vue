<script setup lang="ts">
// Around every page. It stays as it is while the visitor goes from one page to another.
import { Link } from '@inertiajs/vue3';
</script>

<template>
  <header>
    <nav>
      <Link href="/">Home</Link>
      <Link href="/greeting">A greeting</Link>
    </nav>
  </header>
  <main>
    <p v-if="typeof $page.flash.status === 'string'" role="status">{{ $page.flash.status }}</p>
    <slot />
  </main>
</template>

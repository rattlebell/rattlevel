<script setup lang="ts">
import { Form } from '@inertiajs/vue3';
</script>

<template>
  <h1>A greeting</h1>
  <Form action="/greeting" method="post" #default="{ errors, processing }">
    <label for="name">Your name</label>
    <input
      id="name"
      name="name"
      :aria-invalid="errors.name !== undefined"
      :aria-describedby="errors.name === undefined ? undefined : 'name-error'"
    />
    <p v-if="errors.name !== undefined" id="name-error" role="alert">{{ errors.name }}</p>
    <p>
      <button :disabled="processing">Greet</button>
    </p>
  </Form>
</template>

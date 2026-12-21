<template>
  <Layout>
    <template #nav-bar-content-after>
      <LanguageToggle />
    </template>
  </Layout>
</template>

<script setup lang="ts">
import { onMounted } from 'vue';
import DefaultTheme from 'vitepress/theme';
import LanguageToggle from './components/LanguageToggle.vue';
import { initBilingualMode } from './composables/useBilingualMode';

const { Layout } = DefaultTheme;

onMounted(() => {
  initBilingualMode();
});
</script>

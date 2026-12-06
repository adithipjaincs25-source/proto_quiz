<template>
  <main class="center-wrap">
    <section class="card center-card" role="alert">
      <h1>Unexpected Error</h1>
      <p>An error occurred while loading this page. Please try again.</p>
      <router-link to="/lobby" class="btn btn-primary">Back to Safety</router-link>
    </section>
  </main>
</template>

<style scoped>
.center-wrap {
  min-height: 70vh;
  display: grid;
  place-items: center;
  padding: var(--space-4);
}

.center-card {
  max-width: 440px;
  text-align: center;
}
</style>

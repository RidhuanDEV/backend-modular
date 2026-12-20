<script setup lang="ts">
import { useForm } from "@tanstack/vue-form";
import FormFrame from "@/components/ui/FormFrame.vue";
import TextField from "@/components/ui/TextField.vue";
import { bind } from "@/components/ui/form";

const { initial } = defineProps<{ initial: string }>();
const emit = defineEmits<{ search: [value: string] }>();

const form = useForm({
  defaultValues: { search: initial },
  onSubmit: ({ value }) => {
    emit("search", value.search.trim());
  },
});
</script>

<template>
  <div role="search">
    <FormFrame label="Search" :submit="form.handleSubmit" :busy="false">
      <form.Field v-slot="slot" name="search">
        <TextField label="Search by email" type="search" v-bind="bind(slot)" />
      </form.Field>
    </FormFrame>
  </div>
</template>

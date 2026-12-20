<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { useAction } from "@/app/queries";
import { endpoints } from "@/core/api/endpoints";
import { describeError } from "@/core/api/errors";
import { FILE_TYPES, newFile, type UploadedFile } from "@/core/api/schemas";

/** Uploads a file as soon as it is chosen. Needs `PERMISSIONS.uploads`. */
defineProps<{ label: string }>();
/** Keep the file's `id`: it is how other records refer to it. */
const emit = defineEmits<{ uploaded: [file: UploadedFile] }>();

const id = useId();
const { mutate, reset, isPending, isSuccess, error, variables } = useAction(
  endpoints.uploads.create,
);
const problem = ref<string>();
const failure = computed(
  () =>
    problem.value ??
    (error.value === null ? undefined : describeError(error.value)),
);
const status = computed(() => {
  const name = variables.value?.body.file.name ?? "";
  if (isPending.value) {
    return `Uploading ${name}`;
  }
  return isSuccess.value ? `Uploaded ${name}` : "PNG, JPEG or PDF, up to 10 MB";
});

function choose({ currentTarget: input }: Event): void {
  if (!(input instanceof HTMLInputElement)) {
    return;
  }
  const [file] = input.files ?? [];
  if (file === undefined) {
    return;
  }
  const checked = newFile.safeParse({ file });
  // Without this, choosing the same file again would do nothing.
  input.value = "";
  problem.value = checked.error?.issues[0]?.message;
  reset();
  if (checked.success) {
    mutate(
      { body: checked.data },
      {
        onSuccess: ({ data }) => {
          emit("uploaded", data);
        },
      },
    );
  }
}
</script>

<template>
  <div class="field">
    <label :for="id">{{ label }}</label>
    <input
      :id="id"
      type="file"
      class="input input-file"
      :accept="FILE_TYPES.join()"
      :disabled="isPending"
      :aria-invalid="failure !== undefined"
      :aria-describedby="`${id}-hint ${id}-error`"
      @change="choose"
    />
    <p :id="`${id}-hint`" class="field-hint" role="status">{{ status }}</p>
    <p :id="`${id}-error`" class="field-error" role="alert">{{ failure }}</p>
  </div>
</template>

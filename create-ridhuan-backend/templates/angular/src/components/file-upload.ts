import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from "@angular/core";
import { injectAction } from "@/app/queries";
import { endpoints } from "@/core/api/endpoints";
import { describeError } from "@/core/api/errors";
import { FILE_TYPES, newFile, type UploadedFile } from "@/core/api/schemas";

let count = 0;

/** Uploads a file as soon as it is chosen. Needs `PERMISSIONS.uploads`. */
@Component({
  selector: "app-file-upload",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: "field" },
  template: `
    <label [attr.for]="id">{{ label() }}</label>
    <input
      #picker
      [id]="id"
      type="file"
      class="input input-file"
      [accept]="accept"
      [disabled]="upload.isPending()"
      [attr.aria-invalid]="failure() !== undefined"
      [attr.aria-describedby]="id + '-hint ' + id + '-error'"
      (change)="choose(picker)"
    />
    <p [id]="id + '-hint'" class="field-hint" role="status">{{ status() }}</p>
    <p [id]="id + '-error'" class="field-error" role="alert">{{ failure() }}</p>
  `,
})
export class FileUpload {
  readonly label = input.required<string>();
  /** Keep the file's `id`: it is how other records refer to it. */
  readonly uploaded = output<UploadedFile>();

  protected readonly id = `file-upload-${count++}`;
  protected readonly accept = FILE_TYPES.join();
  protected readonly upload = injectAction(endpoints.uploads.create);
  private readonly problem = signal<string | undefined>(undefined);
  protected readonly failure = computed(() => {
    const error = this.upload.error();
    return (
      this.problem() ?? (error === null ? undefined : describeError(error))
    );
  });
  protected readonly status = computed(() => {
    const name = this.upload.variables()?.body.file.name ?? "";
    if (this.upload.isPending()) {
      return `Uploading ${name}`;
    }
    return this.upload.isSuccess()
      ? `Uploaded ${name}`
      : "PNG, JPEG or PDF, up to 10 MB";
  });

  protected choose(picker: HTMLInputElement): void {
    const [file] = picker.files ?? [];
    if (file === undefined) {
      return;
    }
    const checked = newFile.safeParse({ file });
    // Without this, choosing the same file again would do nothing.
    picker.value = "";
    this.problem.set(checked.error?.issues[0]?.message);
    this.upload.reset();
    if (checked.success) {
      this.upload.mutate(
        { body: checked.data },
        {
          onSuccess: ({ data }) => {
            this.uploaded.emit(data);
          },
        },
      );
    }
  }
}

import { useId, useState, type ChangeEvent } from "react";
import { useAction } from "@/app/queries";
import { endpoints } from "@/core/api/endpoints";
import { describeError } from "@/core/api/errors";
import { FILE_TYPES, newFile, type UploadedFile } from "@/core/api/schemas";

interface FileUploadProps {
  label: string;
  /** Keep the `id`: it is how other records refer to the file. */
  onUploaded: (file: UploadedFile) => void;
}

/** Uploads a file as soon as it is chosen. Needs `PERMISSIONS.uploads`. */
export function FileUpload({ label, onUploaded }: FileUploadProps) {
  const id = useId();
  const upload = useAction(endpoints.uploads.create);
  const [problem, setProblem] = useState<string>();
  const error =
    problem ?? (upload.isError ? describeError(upload.error) : undefined);
  const name = upload.variables?.body.file.name ?? "";

  function choose({ currentTarget }: ChangeEvent<HTMLInputElement>): void {
    const [file] = currentTarget.files ?? [];
    if (file === undefined) {
      return;
    }
    const checked = newFile.safeParse({ file });
    // Without this, choosing the same file again would do nothing.
    currentTarget.value = "";
    setProblem(checked.error?.issues[0]?.message);
    upload.reset();
    if (checked.success) {
      upload.mutate(
        { body: checked.data },
        {
          onSuccess: ({ data }) => {
            onUploaded(data);
          },
        },
      );
    }
  }

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="file"
        className="input input-file"
        accept={FILE_TYPES.join()}
        disabled={upload.isPending}
        aria-invalid={error !== undefined}
        aria-describedby={`${id}-hint ${id}-error`}
        onChange={choose}
      />
      <p id={`${id}-hint`} className="field-hint" role="status">
        {upload.isPending && `Uploading ${name}`}
        {upload.isSuccess && `Uploaded ${name}`}
        {!upload.isPending &&
          !upload.isSuccess &&
          "PNG, JPEG or PDF, up to 10 MB"}
      </p>
      <p id={`${id}-error`} className="field-error" role="alert">
        {error}
      </p>
    </div>
  );
}

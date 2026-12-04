import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { bytesFromBase64, bytesToBase64 } from "./byte-transport.js";

import type { AppShellProps } from "@mdeditor/ui";
import {
  DocumentConflictError,
  type RestoredApplicationSession,
  parseRecoverySnapshot,
  serializeRecoverySnapshotAsync,
  type WorkspaceImageInspection,
  type WorkspaceImageConsolidationPreview,
  type WorkspaceImageMovePreview,
  type WorkspaceImageReferenceInspection,
  type WorkspaceDocumentMovePreview,
  type WorkspaceLinkMoveResult,
  type WorkspaceSearchEvent,
  type ExportDocxResult,
} from "@mdeditor/document-session";

type DocumentAdapter = NonNullable<AppShellProps["documentAdapter"]>;
type OpenedDocumentFile = Awaited<ReturnType<DocumentAdapter["openDocument"]>>;
type OpenedDocument = NonNullable<OpenedDocumentFile>;
type SaveDocumentRequest = Parameters<DocumentAdapter["saveDocument"]>[0];
type SaveDocumentAsRequest = Parameters<DocumentAdapter["saveDocumentAs"]>[0];
type ExportHtmlRequest = Parameters<DocumentAdapter["exportHtml"]>[0];
type ExportPdfRequest = Parameters<
  NonNullable<DocumentAdapter["exportPdf"]>
>[0];
type ExportImageRequest = Parameters<DocumentAdapter["exportImage"]>[0];
type ExportDocxRequest = Parameters<DocumentAdapter["exportDocx"]>[0];
type SavedDocumentFile = Awaited<ReturnType<DocumentAdapter["saveDocument"]>>;
type OpenedWorkspace = Awaited<ReturnType<DocumentAdapter["openWorkspace"]>>;

interface OpenDocumentResponse {
  readonly path: string;
  readonly bytes: string;
  readonly diskFingerprint: string;
}

type ExternalDocumentResponse =
  | { readonly kind: "opened"; readonly document: OpenDocumentResponse }
  | { readonly kind: "error"; readonly path: string; readonly message: string };

interface OpenWorkspaceLinkResponse {
  readonly document: OpenDocumentResponse;
  readonly relativePath: string;
  readonly fragment: string | null;
}

interface ImportedWorkspaceImageResponse {
  readonly relativePath: string;
  readonly markdownPath: string;
  readonly suggestedAlt: string;
}

interface SaveDocumentPayload {
  readonly path: string;
  readonly bytes: string;
  readonly expectedFingerprint: string;
}

interface SaveDocumentAsPayload {
  readonly bytes: string;
  readonly suggestedName: string;
}

interface ExportHtmlPayload {
  readonly bytes: string;
  readonly suggestedName: string;
}

interface ExportImagePayload {
  readonly bytes: string;
  readonly suggestedName: string;
}

type ExportDocxPayload = Omit<ExportDocxRequest, "bytes"> & {
  readonly bytes: string;
};

function toSavedDocument(response: SavedDocumentFile): SavedDocumentFile {
  return response;
}

function toOpenedDocument(response: OpenDocumentResponse): OpenedDocument {
  return { ...response, bytes: bytesFromBase64(response.bytes) };
}

function toExternalDocumentEvent(response: ExternalDocumentResponse) {
  return response.kind === "opened"
    ? { kind: "opened" as const, document: toOpenedDocument(response.document) }
    : response;
}

export function createDesktopDocumentAdapter(): DocumentAdapter {
  return {
    async readAuthorizedDocument(path) {
      return toOpenedDocument(
        await invoke<OpenDocumentResponse>("read_authorized_document", {
          path,
        }),
      );
    },
    async revealDocument(path) {
      await invoke("reveal_document", { path });
    },
    async restoreApplicationSession() {
      const response = await invoke<
        Omit<RestoredApplicationSession, "documents"> & {
          documents: {
            document: OpenDocumentResponse;
            position: RestoredApplicationSession["documents"][number]["position"];
          }[];
        }
      >("restore_application_session");
      return {
        ...response,
        documents: response.documents.map(({ document, position }) => ({
          document: toOpenedDocument(document),
          position,
        })),
      };
    },
    async saveApplicationSession(session) {
      await invoke("save_application_session", { session });
    },
    async openDocument(): Promise<OpenedDocumentFile> {
      const response = await invoke<OpenDocumentResponse | null>(
        "open_document",
      );
      if (response === null) return null;

      return toOpenedDocument(response);
    },

    async openStartupDocuments() {
      const responses = await invoke<ExternalDocumentResponse[]>(
        "open_startup_documents",
      );
      return responses.map(toExternalDocumentEvent);
    },

    async subscribeExternalDocuments(listener) {
      return listen("external-document-opened", (event) => {
        listener(
          toExternalDocumentEvent(event.payload as ExternalDocumentResponse),
        );
      });
    },

    async openWorkspace(initialRoot): Promise<OpenedWorkspace> {
      return invoke<OpenedWorkspace>(
        "open_workspace",
        initialRoot === undefined ? undefined : { initialRoot },
      );
    },

    async listRecentWorkspaces() {
      return invoke<readonly string[]>("list_recent_workspaces");
    },

    async refreshWorkspace(root) {
      return invoke<NonNullable<OpenedWorkspace>>("refresh_workspace", {
        root,
      });
    },

    async closeWorkspace(root) {
      await invoke("close_workspace", { root });
    },

    async subscribeWorkspaceChanges(listener) {
      return listen("workspace-changed", (event) => {
        listener(event.payload as { readonly root: string });
      });
    },

    async openWorkspaceDocument(root, relativePath) {
      const response = await invoke<OpenDocumentResponse>(
        "open_workspace_document",
        { root, relativePath },
      );
      return toOpenedDocument(response);
    },

    async readWorkspaceDocument(root, relativePath) {
      const response = await invoke<OpenDocumentResponse>(
        "read_workspace_document",
        { root, relativePath },
      );
      return toOpenedDocument(response);
    },

    async openWorkspaceLink(root, sourceRelativePath, target) {
      const response = await invoke<
        OpenWorkspaceLinkResponse | { readonly missingRelativePath: string }
      >("open_workspace_link", { root, sourceRelativePath, target });
      if ("missingRelativePath" in response) return response;
      return {
        ...response,
        document: toOpenedDocument(response.document),
      };
    },

    async openExternalUrl(url) {
      await openUrl(url);
    },

    async importWorkspaceImage(root, sourceRelativePath, assetDirectory) {
      return invoke<ImportedWorkspaceImageResponse | null>(
        "import_workspace_image",
        { root, sourceRelativePath, assetDirectory: assetDirectory ?? null },
      );
    },

    async importWorkspaceImageData(
      root,
      sourceRelativePath,
      fileName,
      bytes,
      assetDirectory,
    ) {
      return invoke<ImportedWorkspaceImageResponse>(
        "import_workspace_image_data",
        {
          root,
          sourceRelativePath,
          fileName,
          bytes: bytesToBase64(bytes),
          assetDirectory: assetDirectory ?? null,
        },
      );
    },

    async readWorkspaceImage(root, sourceRelativePath, target) {
      const response = await invoke<{ readonly dataUrl: string }>(
        "read_workspace_image",
        { root, sourceRelativePath, target },
      );
      return response.dataUrl;
    },

    async importDocumentImage(documentPath, assetDirectory) {
      return invoke<ImportedWorkspaceImageResponse | null>(
        "import_document_image",
        {
          documentPath,
          assetDirectory: assetDirectory ?? null,
        },
      );
    },

    async importDocumentImageData(
      documentPath,
      fileName,
      bytes,
      assetDirectory,
    ) {
      return invoke<ImportedWorkspaceImageResponse>(
        "import_document_image_data",
        {
          documentPath,
          fileName,
          bytes: bytesToBase64(bytes),
          assetDirectory: assetDirectory ?? null,
        },
      );
    },

    async importDroppedDocumentImage(
      documentPath,
      droppedPath,
      assetDirectory,
      workspaceRoot,
    ) {
      return invoke<ImportedWorkspaceImageResponse>(
        "import_dropped_document_image",
        {
          documentPath,
          droppedPath,
          assetDirectory: assetDirectory ?? null,
          workspaceRoot: workspaceRoot ?? null,
        },
      );
    },

    async revealDocumentImage(documentPath, target, workspaceRoot) {
      await invoke("reveal_document_image", {
        documentPath,
        target,
        workspaceRoot: workspaceRoot ?? null,
      });
    },
    async readDocumentImage(documentPath, target) {
      const response = await invoke<{ readonly dataUrl: string }>(
        "read_document_image",
        { documentPath, target },
      );
      return response.dataUrl;
    },

    async subscribeDroppedImages(listener) {
      return listen<string>("external-image-dropped", (event) => {
        listener(event.payload);
      });
    },

    async inspectWorkspaceImages(root) {
      return invoke<WorkspaceImageInspection>("inspect_workspace_images", {
        root,
      });
    },

    async previewWorkspaceImageMove(
      root,
      sourceRelativePath,
      destinationRelativePath,
    ) {
      return invoke<WorkspaceImageMovePreview>("preview_workspace_image_move", {
        root,
        sourceRelativePath,
        destinationRelativePath,
      });
    },

    async inspectWorkspaceImageReferences(root, sourceRelativePath) {
      return invoke<WorkspaceImageReferenceInspection>(
        "inspect_workspace_image_references",
        { root, sourceRelativePath },
      );
    },

    async moveWorkspaceImageWithReferences(
      root,
      sourceRelativePath,
      destinationRelativePath,
      approval,
    ) {
      return invoke<WorkspaceLinkMoveResult>(
        "move_workspace_image_with_references",
        {
          request: {
            root,
            sourceRelativePath,
            destinationRelativePath,
            ...approval,
          },
        },
      );
    },

    async copyWorkspaceImageWithReferences(
      root,
      sourceRelativePath,
      destinationRelativePath,
      approval,
    ) {
      return invoke<WorkspaceLinkMoveResult>(
        "copy_workspace_image_with_references",
        {
          request: {
            root,
            sourceRelativePath,
            destinationRelativePath,
            ...approval,
          },
        },
      );
    },

    async previewWorkspaceImageConsolidation(root, destinationRelativePath) {
      return invoke<WorkspaceImageConsolidationPreview>(
        "preview_workspace_image_consolidation",
        { root, destinationRelativePath },
      );
    },

    async consolidateWorkspaceImages(
      root,
      destinationRelativePath,
      expectedPreview,
      openDocumentFingerprints,
    ) {
      return invoke<WorkspaceLinkMoveResult>("consolidate_workspace_images", {
        request: {
          root,
          destinationRelativePath,
          expectedPreview,
          openDocumentFingerprints,
        },
      });
    },

    async previewWorkspaceDocumentMove(
      root,
      sourceRelativePath,
      destinationRelativePath,
    ) {
      return invoke<WorkspaceDocumentMovePreview>(
        "preview_workspace_document_move",
        { root, sourceRelativePath, destinationRelativePath },
      );
    },

    async moveWorkspaceDocumentWithLinks(
      root,
      sourceRelativePath,
      destinationRelativePath,
      approval,
    ) {
      return invoke<
        Awaited<ReturnType<DocumentAdapter["moveWorkspaceDocumentWithLinks"]>>
      >("move_workspace_document_with_links", {
        request: {
          root,
          sourceRelativePath,
          destinationRelativePath,
          ...approval,
        },
      });
    },

    async createWorkspaceFile(root, relativePath) {
      const response = await invoke<OpenDocumentResponse>(
        "create_workspace_file",
        { root, relativePath },
      );
      return toOpenedDocument(response);
    },

    async createWorkspaceDirectory(root, relativePath) {
      await invoke("create_workspace_directory", { root, relativePath });
    },

    async moveWorkspaceEntry(
      root,
      sourceRelativePath,
      destinationRelativePath,
    ) {
      return invoke<
        readonly { readonly fromPath: string; readonly toPath: string }[]
      >("move_workspace_entry", {
        root,
        sourceRelativePath,
        destinationRelativePath,
      });
    },

    async copyWorkspaceEntry(
      root,
      sourceRelativePath,
      destinationRelativePath,
    ) {
      await invoke("copy_workspace_entry", {
        root,
        sourceRelativePath,
        destinationRelativePath,
      });
    },

    async deleteWorkspaceEntry(root, relativePath) {
      await invoke("delete_workspace_entry", { root, relativePath });
    },

    async deleteWorkspaceImage(root, relativePath, expectedReferences) {
      await invoke("delete_workspace_image", {
        root,
        relativePath,
        expectedReferences,
      });
    },

    async releaseDocumentAuthorization(path, rememberClosed) {
      await invoke("release_document_authorization", { path, rememberClosed });
    },

    async subscribeWorkspaceSearch(listener) {
      return listen("workspace-search", (event) => {
        listener(event.payload as WorkspaceSearchEvent);
      });
    },

    async startWorkspaceSearch(root, requestId, query, options) {
      await invoke("start_workspace_search", {
        root,
        requestId,
        query,
        options,
      });
    },

    async cancelWorkspaceSearch(requestId) {
      await invoke("cancel_workspace_search", { requestId });
    },

    async openRecentDocument(
      path,
      reopenClosed,
    ): Promise<NonNullable<OpenedDocumentFile>> {
      const response = await invoke<OpenDocumentResponse>(
        "open_recent_document",
        { path, reopenClosed },
      );
      return toOpenedDocument(response);
    },

    async listRecentDocuments() {
      return invoke<string[]>("list_recent_documents");
    },

    async saveDocument(
      request: SaveDocumentRequest,
    ): Promise<SavedDocumentFile> {
      const payload: SaveDocumentPayload = {
        ...request,
        bytes: bytesToBase64(request.bytes),
      };
      try {
        return toSavedDocument(
          await invoke<SavedDocumentFile>("save_document", {
            request: payload,
          }),
        );
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          "message" in error
        ) {
          if (error.code === "external-change")
            throw new DocumentConflictError(String(error.message), {
              cause: error,
            });
          throw new Error(String(error.message), { cause: error });
        }
        throw error;
      }
    },

    async renameDocument(request) {
      return invoke<Awaited<ReturnType<DocumentAdapter["renameDocument"]>>>(
        "rename_document",
        { request },
      );
    },

    async saveDocumentAs(
      request: SaveDocumentAsRequest,
    ): Promise<SavedDocumentFile | null> {
      const payload: SaveDocumentAsPayload = {
        ...request,
        bytes: bytesToBase64(request.bytes),
      };
      const response = await invoke<SavedDocumentFile | null>(
        "save_document_as",
        { request: payload },
      );
      return response === null ? null : toSavedDocument(response);
    },

    async exportHtml(request: ExportHtmlRequest): Promise<string | null> {
      const payload: ExportHtmlPayload = {
        ...request,
        bytes: bytesToBase64(request.bytes),
      };
      return invoke<string | null>("export_html", { request: payload });
    },

    async exportPdf(request: ExportPdfRequest): Promise<string | null> {
      return invoke<string | null>("export_pdf", {
        request: { ...request, bytes: bytesToBase64(request.bytes) },
      });
    },

    async exportImage(request: ExportImageRequest): Promise<string | null> {
      const payload: ExportImagePayload = {
        ...request,
        bytes: bytesToBase64(request.bytes),
      };
      return invoke<string | null>("export_image", { request: payload });
    },

    async getPandocStatus() {
      return invoke("get_pandoc_status");
    },

    async getDocxReferenceTemplate() {
      return invoke("get_docx_reference_template");
    },

    async getDocxExportPageBounds(referenceTemplateId) {
      return invoke("get_docx_export_page_bounds", { referenceTemplateId });
    },

    async importDocxReferenceTemplate(request) {
      return invoke("import_docx_reference_template", {
        request: { ...request, bytes: bytesToBase64(request.bytes) },
      });
    },

    async clearDocxReferenceTemplate() {
      await invoke("clear_docx_reference_template");
    },

    async exportDocx(
      request: ExportDocxRequest,
    ): Promise<ExportDocxResult | null> {
      const payload: ExportDocxPayload = {
        ...request,
        bytes: bytesToBase64(request.bytes),
      };
      return invoke<ExportDocxResult | null>("export_docx", {
        request: payload,
      });
    },

    async loadRecoverySnapshot() {
      const bytes = await invoke<string | null>("load_recovery_snapshot");
      return bytes === null
        ? null
        : parseRecoverySnapshot(bytesFromBase64(bytes));
    },

    async saveRecoverySnapshot(snapshot) {
      await invoke(
        "save_recovery_snapshot",
        await serializeRecoverySnapshotAsync(snapshot),
      );
    },

    async clearRecoverySnapshot() {
      await invoke("clear_recovery_snapshot");
    },
  };
}

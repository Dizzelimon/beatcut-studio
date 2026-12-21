package app.beatcut.mobile;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashSet;

/** Read-only, bounded traversal of the tree granted by the system picker. */
final class SampleFolder {
    private static final String[] COLUMNS = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE };

    static Uri[] collect(ContentResolver resolver, Uri tree) {
        ArrayList<Uri> files = new ArrayList<>();
        ArrayDeque<String> pending = new ArrayDeque<>();
        HashSet<String> seen = new HashSet<>();
        pending.add(DocumentsContract.getTreeDocumentId(tree));
        long remaining = 96L * 1024 * 1024;
        int checked = 0;
        while (!pending.isEmpty() && seen.size() < 32 && files.size() < 100 && checked < 4096) {
            String id = pending.remove();
            if (!seen.add(id)) continue;
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id);
            try (Cursor rows = resolver.query(children, COLUMNS, null, null, null)) {
                if (rows == null) continue;
                while (files.size() < 100 && checked < 4096 && rows.moveToNext()) {
                    checked++;
                    String child = rows.getString(0);
                    if (child == null) continue;
                    if (Document.MIME_TYPE_DIR.equals(rows.getString(2))) {
                        if (pending.size() < 32) pending.add(child);
                        continue;
                    }
                    String name = rows.getString(1);
                    long bytes = rows.getLong(3);
                    if (name == null || !name.matches("(?i).*\\.(wav|mp3|flac|ogg|opus|m4a|aac|webm)$")
                        || bytes <= 0 || bytes > 12L * 1024 * 1024 || bytes > remaining) continue;
                    files.add(DocumentsContract.buildDocumentUriUsingTree(tree, child));
                    remaining -= bytes;
                }
            }
        }
        return files.toArray(new Uri[0]);
    }
}

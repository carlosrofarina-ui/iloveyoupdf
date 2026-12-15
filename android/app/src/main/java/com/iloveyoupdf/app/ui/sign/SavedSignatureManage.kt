package com.iloveyoupdf.app.ui.sign

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.DriveFileRenameOutline
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.signvault.SignatureVault
import com.iloveyoupdf.app.ui.Brand

/**
 * Under the saved signatures: the selected one's name with Rename / Delete (48 dp targets), the
 * "kept encrypted on this device" note, and the 3-signature limit when it is reached.
 */
@Composable
internal fun SavedSignatureManage(
    selected: SavedSignature?,
    full: Boolean,
    ink: Color,
    sub: Color,
    onRename: (SavedSignature, String) -> Unit,
    onDelete: (SavedSignature) -> Unit,
) {
    var renaming by remember { mutableStateOf<SavedSignature?>(null) }
    var deleting by remember { mutableStateOf<SavedSignature?>(null) }
    if (selected != null) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                selected.name, color = ink, fontWeight = FontWeight.Medium, fontSize = 14.sp,
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).semantics { heading() },
            )
            TextButton(onClick = { renaming = selected }, modifier = Modifier.heightIn(min = 48.dp)) {
                Icon(Icons.Rounded.DriveFileRenameOutline, null, tint = ink)
                Text(stringResource(R.string.ilyp_vault_rename), color = ink, fontSize = 13.sp)
            }
            TextButton(onClick = { deleting = selected }, modifier = Modifier.heightIn(min = 48.dp)) {
                Icon(Icons.Rounded.DeleteOutline, null, tint = Brand.Red)
                Text(stringResource(R.string.ilyp_vault_delete), color = Brand.Red, fontSize = 13.sp)
            }
        }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.Lock, null, tint = sub)
        Text(
            stringResource(if (full) R.string.ilyp_vault_full else R.string.ilyp_vault_note, SignatureVault.MAX),
            color = sub, fontSize = 12.sp, lineHeight = 16.sp,
        )
    }

    renaming?.let { s ->
        var name by remember(s.id) { mutableStateOf(s.name) }
        AlertDialog(
            onDismissRequest = { renaming = null },
            title = { Text(stringResource(R.string.ilyp_vault_rename_title)) },
            text = {
                OutlinedTextField(
                    value = name, onValueChange = { name = it.take(SignatureVault.MAX_NAME) }, singleLine = true,
                    label = { Text(stringResource(R.string.ilyp_vault_name)) },
                )
            },
            confirmButton = { TextButton(onClick = { onRename(s, name); renaming = null }) { Text(stringResource(R.string.ilyp_vault_save)) } },
            dismissButton = { TextButton(onClick = { renaming = null }) { Text(stringResource(R.string.ilyp_vault_cancel)) } },
        )
    }
    deleting?.let { s ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(stringResource(R.string.ilyp_vault_delete_title, s.name)) },
            text = { Text(stringResource(R.string.ilyp_vault_delete_body)) },
            confirmButton = { TextButton(onClick = { onDelete(s); deleting = null }) { Text(stringResource(R.string.ilyp_vault_delete), color = Brand.Red) } },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text(stringResource(R.string.ilyp_vault_cancel)) } },
        )
    }
}

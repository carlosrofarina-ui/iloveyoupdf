package com.iloveyoupdf.app.ui.reader

import android.app.Activity
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Article
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.reader.ReadAloudPlayer
import com.iloveyoupdf.app.reader.ReflowLine

/** The viewer's ⋮ menu entries for reading: "Read aloud" and "Reading mode". */
@Composable
fun ReaderMenu(expanded: Boolean, onDismiss: () -> Unit, onReadAloud: () -> Unit, onReadingMode: () -> Unit) {
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) {
        DropdownMenuItem(
            text = { Text(stringResource(R.string.reader_read_aloud)) },
            leadingIcon = { Icon(Icons.AutoMirrored.Rounded.VolumeUp, null) },
            onClick = { onDismiss(); onReadAloud() },
        )
        DropdownMenuItem(
            text = { Text(stringResource(R.string.reader_mode)) },
            leadingIcon = { Icon(Icons.AutoMirrored.Rounded.Article, null) },
            onClick = { onDismiss(); onReadingMode() },
        )
    }
}

/** Speech stops when the viewer goes away (but not on a rotation). */
@Composable
fun StopReadAloudOnDispose() {
    val activity = LocalContext.current as? Activity
    DisposableEffect(Unit) {
        onDispose { if (activity?.isChangingConfigurations != true) ReadAloudPlayer.stop() }
    }
}

/** Maps the viewer's text lines (any type) to reflow input. */
fun <T> toReflowLines(
    byPage: Map<Int, List<T>>,
    map: (T) -> ReflowLine,
): Map<Int, List<ReflowLine>> = byPage.mapValues { (_, v) -> v.map(map) }

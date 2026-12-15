package com.iloveyoupdf.app.crash

import android.content.Intent
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.BugReport
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.ui.Brand

/**
 * "O app fechou inesperadamente" on the launch after a crash: share the report (plain text) or
 * ignore it. Either way the report is deleted, so it is offered once.
 */
@Composable
fun CrashReportDialog() {
    val context = LocalContext.current
    var report by remember { mutableStateOf(CrashReporter.pending(context)) }
    val text = report ?: return
    val dark = isSystemInDarkTheme()
    val subject = stringResource(R.string.ilyp_crash_share_subject)
    val dismiss = { CrashReporter.clear(context); report = null }
    AlertDialog(
        onDismissRequest = dismiss,
        icon = { Icon(Icons.Rounded.BugReport, null, tint = Brand.Red) },
        title = { Text(stringResource(R.string.ilyp_crash_title)) },
        text = { Text(stringResource(R.string.ilyp_crash_body)) },
        containerColor = if (dark) Color(0xFF1B2539) else Color.White,
        titleContentColor = if (dark) Color.White else Color(0xFF1B2539),
        textContentColor = if (dark) Color(0xFFB7BED0) else Color(0xFF5B6475),
        confirmButton = {
            Button(
                onClick = {
                    runCatching {
                        context.startActivity(
                            Intent.createChooser(CrashReporter.shareIntent(text, subject), subject)
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                    }
                    dismiss()
                },
                colors = ButtonDefaults.buttonColors(containerColor = Brand.Red, contentColor = Color.White),
            ) { Text(stringResource(R.string.ilyp_crash_share)) }
        },
        dismissButton = {
            TextButton(onClick = dismiss) {
                Text(stringResource(R.string.ilyp_crash_ignore), color = if (dark) Color(0xFFFFE3E7) else Brand.Red)
            }
        },
    )
}

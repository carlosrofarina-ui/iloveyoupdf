package com.iloveyoupdf.app.widget

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.updateAll
import androidx.glance.background
import androidx.glance.color.ColorProvider
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import com.chethan616.clearpdf.MainActivity
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.history.HistoryStore

/**
 * Home-screen widget: "Scan now" plus the last [WidgetFiles.MAX] files the app generated.
 * Resizable; the file list hides in the smallest size. Brand palette, light and dark.
 */
class QuickWidget : GlanceAppWidget() {
    companion object {
        private val SMALL = DpSize(110.dp, 110.dp)
        private val WIDE = DpSize(250.dp, 110.dp)
        private val TALL = DpSize(250.dp, 220.dp)

        private val Red = Color(0xFFFF2D46)
        private val Navy = Color(0xFF1B2539)
        private val Blush = Color(0xFFFFE3E7)
        private val bg = ColorProvider(day = Color(0xFFFFF7F8), night = Navy)
        private val card = ColorProvider(day = Color.White, night = Color(0xFF26314A))
        private val title = ColorProvider(day = Navy, night = Color.White)
        private val muted = ColorProvider(day = Color(0xFF5A6478), night = Color(0xFFB8C0D0))
        private val accent = ColorProvider(day = Red, night = Color(0xFFFF6B7D))
        private val onAccent = ColorProvider(day = Color.White, night = Color.White)
        private val chip = ColorProvider(day = Blush, night = Color(0xFF3A2430))

        /** Refreshes every placed widget (after a file is generated). */
        suspend fun refresh(context: Context) = runCatching { QuickWidget().updateAll(context) }
    }

    override val sizeMode = SizeMode.Responsive(setOf(SMALL, WIDE, TALL))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val files = runCatching { WidgetFiles.pick(HistoryStore.get(context).list()) }.getOrDefault(emptyList())
        provideContent { Content(files) }
    }

    @androidx.compose.runtime.Composable
    private fun Content(files: List<WidgetFile>) {
        val context = LocalContext.current
        val size = LocalSize.current
        val showList = size.height >= 150.dp || size.width >= 220.dp
        Column(
            GlanceModifier.fillMaxSize().background(bg).cornerRadius(24.dp).padding(12.dp),
        ) {
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Image(
                    ImageProvider(R.drawable.brand_symbol), contentDescription = null,
                    modifier = GlanceModifier.size(22.dp),
                )
                Spacer(GlanceModifier.width(8.dp))
                Text(context.getString(R.string.widget_title), style = TextStyle(color = title, fontWeight = FontWeight.Bold, fontSize = 14.sp))
            }
            Spacer(GlanceModifier.height(10.dp))
            val scanLabel = context.getString(R.string.widget_scan_now)
            Row(
                GlanceModifier.fillMaxWidth().background(accent).cornerRadius(18.dp).padding(horizontal = 14.dp, vertical = 10.dp)
                    .clickable(actionStartActivity(deepLink(context, "iloveyoupdf://scan")))
                    .semantics { contentDescription = context.getString(R.string.widget_scan_now_desc) },
                verticalAlignment = Alignment.CenterVertically,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Image(ImageProvider(R.drawable.ic_shortcut_scan), contentDescription = null, modifier = GlanceModifier.size(18.dp))
                Spacer(GlanceModifier.width(8.dp))
                Text(scanLabel, style = TextStyle(color = onAccent, fontWeight = FontWeight.Bold, fontSize = 14.sp))
            }
            if (!showList) return@Column
            Spacer(GlanceModifier.height(10.dp))
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(context.getString(R.string.widget_recent), style = TextStyle(color = muted, fontSize = 12.sp, fontWeight = FontWeight.Medium), modifier = GlanceModifier.defaultWeight())
                Text(
                    context.getString(R.string.widget_see_all),
                    style = TextStyle(color = accent, fontSize = 12.sp, fontWeight = FontWeight.Bold),
                    modifier = GlanceModifier.padding(4.dp).clickable(actionStartActivity(deepLink(context, "iloveyoupdf://history")))
                        .semantics { contentDescription = context.getString(R.string.widget_see_all_desc) },
                )
            }
            Spacer(GlanceModifier.height(4.dp))
            if (files.isEmpty()) {
                Text(
                    context.getString(R.string.widget_empty),
                    style = TextStyle(color = muted, fontSize = 12.sp),
                    modifier = GlanceModifier.fillMaxWidth().background(card).cornerRadius(14.dp).padding(12.dp),
                )
            } else files.forEach { f ->
                Row(
                    GlanceModifier.fillMaxWidth().padding(vertical = 2.dp)
                        .clickable(actionStartActivity(openFile(context, f)))
                        .semantics { contentDescription = context.getString(R.string.widget_open_file_desc, f.name) },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        GlanceModifier.fillMaxWidth().background(card).cornerRadius(14.dp).padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            if (f.name.lowercase().endsWith(".pdf")) "PDF" else f.name.substringAfterLast('.', "").uppercase().take(4),
                            style = TextStyle(color = accent, fontSize = 10.sp, fontWeight = FontWeight.Bold),
                            modifier = GlanceModifier.background(chip).cornerRadius(8.dp).padding(horizontal = 6.dp, vertical = 2.dp),
                        )
                        Spacer(GlanceModifier.width(8.dp))
                        Text(f.name, maxLines = 1, style = TextStyle(color = title, fontSize = 13.sp))
                    }
                }
            }
        }
    }

    private fun deepLink(context: Context, uri: String) =
        Intent(Intent.ACTION_VIEW, Uri.parse(uri)).setComponent(ComponentName(context, MainActivity::class.java))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)

    /** Opens the file in the app's reader (MainActivity hands file VIEWs to its document window). */
    private fun openFile(context: Context, f: WidgetFile) =
        Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse(f.uri), f.mime ?: "application/pdf")
            .setComponent(ComponentName(context, MainActivity::class.java))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
}

class QuickWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = QuickWidget()
}

package com.iloveyoupdf.app.ui.share

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material.icons.rounded.Smartphone
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.share.ShareChoice
import com.iloveyoupdf.app.share.ShareRouting
import com.iloveyoupdf.app.share.SharedFile
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.toolDesc
import com.iloveyoupdf.app.ui.toolIcon
import com.iloveyoupdf.app.ui.toolName

/** Files arrived through Android's Share sheet: pick what to do with them. */
@Composable
fun ShareTargetScreen(files: List<SharedFile>, onBack: () -> Unit, onChoose: (ShareChoice) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val choices = ShareRouting.choices(files)
    Column(Modifier.fillMaxSize().background(scheme.background).statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.ilyp_share_back), tint = scheme.onBackground) }
            Text(stringResource(R.string.ilyp_share_title), style = MaterialTheme.typography.titleLarge, color = scheme.onBackground)
        }
        // what arrived
        Column(
            Modifier.padding(horizontal = 16.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Brand.gradient).padding(16.dp),
        ) {
            Text(pluralStringResource(R.plurals.ilyp_share_received, files.size, files.size), color = Color.White, style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(4.dp))
            files.take(4).forEach { Text(it.nameWithExtension, color = Color.White.copy(alpha = 0.9f), style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            if (files.size > 4) Text("+${files.size - 4}", color = Color.White.copy(alpha = 0.9f), style = MaterialTheme.typography.bodySmall)
        }
        if (choices.isEmpty()) {
            Text(stringResource(R.string.ilyp_share_none), color = scheme.onSurfaceVariant, modifier = Modifier.padding(24.dp))
        }
        LazyColumn(contentPadding = PaddingValues(16.dp, 14.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(choices, key = { (it as? ShareChoice.UseTool)?.tool?.id ?: "open" }) { choice ->
                when (choice) {
                    ShareChoice.Open -> ChoiceRow(Icons.Rounded.FileOpen, stringResource(R.string.ilyp_share_open), stringResource(R.string.ilyp_share_open_desc), true) { onChoose(choice) }
                    is ShareChoice.UseTool -> ChoiceRow(toolIcon(choice.tool.id), toolName(choice.tool), toolDesc(choice.tool), choice.tool.isLocal) { onChoose(choice) }
                }
            }
        }
    }
}

@Composable
private fun ChoiceRow(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String, desc: String, local: Boolean, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(scheme.surface)
            .border(1.dp, scheme.outlineVariant, RoundedCornerShape(18.dp))
            .clickable(onClick = onClick).padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(44.dp).clip(RoundedCornerShape(13.dp)).background(scheme.primaryContainer), contentAlignment = Alignment.Center) {
            Icon(icon, null, tint = scheme.primary)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = scheme.onSurface, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(desc, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Icon(
            if (local) Icons.Rounded.Smartphone else Icons.Rounded.Cloud,
            stringResource(if (local) R.string.ilyp_ui_badge_local else R.string.ilyp_ui_badge_server),
            tint = scheme.onSurfaceVariant.copy(alpha = 0.7f), modifier = Modifier.size(16.dp),
        )
    }
}


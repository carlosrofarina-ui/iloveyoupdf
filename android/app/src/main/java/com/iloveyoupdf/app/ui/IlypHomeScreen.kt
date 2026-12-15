package com.iloveyoupdf.app.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.DocumentScanner
import androidx.compose.material.icons.rounded.FileOpen
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Dns
import androidx.compose.material.icons.rounded.Smartphone
import androidx.compose.material.icons.rounded.Translate
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.Computer
import androidx.compose.material.icons.rounded.EditNote
import androidx.compose.material.icons.rounded.AccountTree
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.tools.Tool
import com.iloveyoupdf.app.ui.motion.depth
import com.iloveyoupdf.app.ui.motion.pressable
import com.iloveyoupdf.app.ui.motion.sharedHero
import com.iloveyoupdf.app.ui.motion.sheen
import com.iloveyoupdf.app.tools.ToolCatalog
import com.iloveyoupdf.app.tools.ToolGroup

/** Home: the site's tool grid, grouped the same way, with search. */
@Composable
fun IlypHomeScreen(
    onOpenTool: (Tool) -> Unit,
    onScan: () -> Unit,
    onPhotoText: () -> Unit = {},
    onHistory: () -> Unit = {},
    onEditPdf: () -> Unit = {},
    onFlows: () -> Unit = {},
    onSendToComputer: () -> Unit = {},
    onOpenPdf: () -> Unit,
    onServerSettings: () -> Unit,
    modifier: Modifier = Modifier,
    online: Boolean = com.iloveyoupdf.app.offline.rememberOnline(),
) {
    var query by rememberSaveable { mutableStateOf("") }
    val res = androidx.compose.ui.platform.LocalResources.current
    val names = ToolCatalog.tools.associate { t ->
        t.id to listOfNotNull(msgRes("tool_${toolKey(t)}_name"), msgRes("tool_${toolKey(t)}_desc"))
            .joinToString(" ") { res.getString(it) }
    }
    val found = remember(query, names) { ToolCatalog.search(query) { names[it.id].orEmpty() }.toSet() }
    val searching = query.isNotBlank()

    Box(modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
        LazyVerticalGrid(
            columns = GridCells.Adaptive(158.dp),
            contentPadding = PaddingValues(start = 18.dp, end = 18.dp, top = 12.dp, bottom = 120.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize().statusBarsPadding(),
        ) {
            item(span = { GridItemSpan(maxLineSpan) }) { Header(onServerSettings) }
            if (!online) item(span = { GridItemSpan(maxLineSpan) }) { OfflineHomeBanner() }
            item(span = { GridItemSpan(maxLineSpan) }) {
                SearchField(query, { query = it })
            }
            if (!searching) {
                item(span = { GridItemSpan(maxLineSpan) }) { ScanHero(onScan) }
                item(span = { GridItemSpan(maxLineSpan) }) { GroupTitle(stringResource(R.string.ilyp_ui_quick)) }
                item { QuickCard(Icons.Rounded.FileOpen, stringResource(R.string.ilyp_ui_reader), stringResource(R.string.ilyp_ui_reader_desc), onOpenPdf) }
                item { QuickCard(Icons.Rounded.Translate, stringResource(R.string.ilyp_photo_title), stringResource(R.string.ilyp_photo_home_desc), onPhotoText) }
                item { QuickCard(Icons.Rounded.History, stringResource(R.string.ilyp_hist_title), stringResource(R.string.ilyp_hist_home_desc), onHistory) }
                item { QuickCard(Icons.Rounded.EditNote, stringResource(R.string.ilyp_edit_title), stringResource(R.string.ilyp_edit_home_desc), onEditPdf) }
                item { QuickCard(Icons.Rounded.AccountTree, stringResource(R.string.ilyp_flow_title), stringResource(R.string.ilyp_flow_home_desc), onFlows) }
                item { QuickCard(Icons.Rounded.Computer, stringResource(R.string.ilyp_send_title), stringResource(R.string.ilyp_send_home_desc), onSendToComputer) }
            }
            var any = false
            for (group in ToolGroup.entries) {
                val tools = ToolCatalog.inGroup(group).filter { it in found }
                if (tools.isEmpty()) continue
                any = true
                item(span = { GridItemSpan(maxLineSpan) }, key = "g-${group.id}") { GroupTitle(groupName(group)) }
                items(tools, key = { it.id }) { tool -> ToolCard(tool) { onOpenTool(tool) } }
            }
            if (!any) {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    com.iloveyoupdf.app.ui.motion.SheetProcessing(
                        stringResource(R.string.ilyp_ui_no_results), Modifier.fillMaxWidth().padding(vertical = 32.dp), staticProgress = 0f,
                    )
                }
            }
        }
    }
}

@Composable
private fun Header(onServerSettings: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Image(painterResource(R.drawable.brand_symbol), contentDescription = null, modifier = Modifier.size(34.dp))
            Spacer(Modifier.width(8.dp))
            Text("iloveyoupdf", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onBackground)
            Spacer(Modifier.weight(1f))
            IconButton(onClick = onServerSettings) {
                Icon(Icons.Rounded.Dns, contentDescription = stringResource(R.string.ilyp_ui_api_settings),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Spacer(Modifier.height(18.dp))
        Text(stringResource(R.string.ilyp_ui_home_hello), style = MaterialTheme.typography.headlineMedium,
            color = MaterialTheme.colorScheme.onBackground)
        Spacer(Modifier.height(6.dp))
        Text(stringResource(R.string.ilyp_ui_home_sub), style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun SearchField(query: String, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = query,
        onValueChange = onChange,
        singleLine = true,
        leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
        trailingIcon = {
            if (query.isNotEmpty()) IconButton(onClick = { onChange("") }) {
                Icon(Icons.Rounded.Close, contentDescription = stringResource(R.string.ilyp_ui_remove))
            }
        },
        label = { Text(stringResource(R.string.ilyp_ui_search_label)) },
        placeholder = { Text(stringResource(R.string.ilyp_ui_search_hint)) },
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        shape = RoundedCornerShape(18.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = MaterialTheme.colorScheme.surface,
            unfocusedContainerColor = MaterialTheme.colorScheme.surface,
            unfocusedBorderColor = MaterialTheme.colorScheme.outline,
        ),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun GroupTitle(text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 14.dp, bottom = 2.dp)) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(Brand.gradient))
        Spacer(Modifier.width(8.dp))
        Text(text, style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onBackground)
    }
}

@Composable
private fun QuickCard(icon: ImageVector, title: String, desc: String, onClick: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().heightIn(min = 128.dp)
            .pressable(onClick = onClick)
            .depth(RoundedCornerShape(22.dp), LocalIlypDark.current)
            .clip(RoundedCornerShape(22.dp)).background(Brand.gradient).sheen(true).padding(16.dp),
    ) {
        Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(28.dp))
        Spacer(Modifier.height(14.dp))
        Text(title, style = MaterialTheme.typography.titleSmall, color = Color.White)
        Spacer(Modifier.height(4.dp))
        Text(desc, style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.88f), maxLines = 3)
    }
}

@Composable
fun ToolCard(tool: Tool, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Column(
        Modifier.fillMaxWidth().heightIn(min = 148.dp)
            .pressable(onClick = onClick)
            .depth(RoundedCornerShape(22.dp), LocalIlypDark.current, elevation = 6.dp)
            .clip(RoundedCornerShape(22.dp)).background(scheme.surface).sheen(LocalIlypDark.current)
            .border(1.dp, scheme.outlineVariant, RoundedCornerShape(22.dp)).padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.Top) {
            Box(Modifier.size(42.dp).clip(RoundedCornerShape(13.dp)).background(scheme.primaryContainer), contentAlignment = Alignment.Center) {
                Icon(toolIcon(tool.id), contentDescription = null, tint = scheme.primary, modifier = Modifier.size(24.dp))
            }
            Spacer(Modifier.weight(1f))
            RunBadge(tool.isLocal)
        }
        Spacer(Modifier.height(12.dp))
        Text(toolName(tool), style = MaterialTheme.typography.titleSmall, color = scheme.onSurface, maxLines = 2, overflow = TextOverflow.Ellipsis)
        Spacer(Modifier.height(4.dp))
        Text(toolDesc(tool), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant, maxLines = 3, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun RunBadge(local: Boolean) {
    val label = stringResource(if (local) R.string.ilyp_ui_badge_local else R.string.ilyp_ui_badge_server)
    Icon(
        if (local) Icons.Rounded.Smartphone else Icons.Rounded.Cloud,
        contentDescription = label,
        tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.7f),
        modifier = Modifier.size(16.dp),
    )
}

/** The scanner, featured at the top of the home: brand gradient, camera glyph inside crop brackets. */
@Composable
private fun ScanHero(onScan: () -> Unit) {
    Row(
        Modifier.fillMaxWidth()
            .pressable(onClick = onScan)
            .depth(RoundedCornerShape(22.dp), LocalIlypDark.current, elevation = 14.dp)
            .clip(RoundedCornerShape(22.dp)).background(Brand.gradient).sheen(true).padding(18.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(56.dp), contentAlignment = Alignment.Center) {
            androidx.compose.foundation.Canvas(Modifier.fillMaxSize()) {
                val l = 14.dp.toPx(); val sw = 3.dp.toPx(); val w = size.width; val h = size.height
                for ((c, d) in listOf(
                    androidx.compose.ui.geometry.Offset(0f, 0f) to androidx.compose.ui.geometry.Offset(1f, 1f),
                    androidx.compose.ui.geometry.Offset(w, 0f) to androidx.compose.ui.geometry.Offset(-1f, 1f),
                    androidx.compose.ui.geometry.Offset(w, h) to androidx.compose.ui.geometry.Offset(-1f, -1f),
                    androidx.compose.ui.geometry.Offset(0f, h) to androidx.compose.ui.geometry.Offset(1f, -1f),
                )) {
                    drawLine(Color.White, c, c + androidx.compose.ui.geometry.Offset(l * d.x, 0f), sw, androidx.compose.ui.graphics.StrokeCap.Round)
                    drawLine(Color.White, c, c + androidx.compose.ui.geometry.Offset(0f, l * d.y), sw, androidx.compose.ui.graphics.StrokeCap.Round)
                }
            }
            Icon(Icons.Rounded.DocumentScanner, null, tint = Color.White, modifier = Modifier.size(28.dp))
        }
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.ilyp_scan_title), color = Color.White, style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.sharedHero("scan-title"))
            Spacer(Modifier.height(2.dp))
            Text(stringResource(R.string.ilyp_scan_home_badge), color = Color.White.copy(alpha = 0.9f), style = MaterialTheme.typography.bodyMedium)
        }
    }
}

/** Offline: on-device tools still work, server ones can be queued. */
@Composable
private fun OfflineHomeBanner() {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(18.dp)).background(Brand.Navy).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Rounded.Smartphone, null, tint = Color.White, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.ilyp_offline_title), color = Color.White, style = MaterialTheme.typography.titleSmall)
            Text(stringResource(R.string.ilyp_offline_home), color = Color.White.copy(alpha = 0.85f), style = MaterialTheme.typography.bodySmall)
        }
    }
}

package com.chethan616.clearpdf.ui.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.FolderOpen
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.chethan616.clearpdf.R
import com.chethan616.clearpdf.ui.theme.LocalIsDarkMode
import com.iloveyoupdf.app.ui.Brand
import com.kyant.backdrop.Backdrop

/**
 * iloveyoupdf's bottom navigation: a floating pill; the selected tab grows into a coral-gradient
 * capsule with its label. Tab 0 = Tools (home), 1 = Files (recents), 2 = Settings.
 */
@Composable
fun DocsBottomTabs(
    selectedTab: () -> Int,
    onTabSelected: (Int) -> Unit,
    @Suppress("UNUSED_PARAMETER") backdrop: Backdrop,
    modifier: Modifier = Modifier
) {
    IlypBottomBar(selectedTab(), onTabSelected, LocalIsDarkMode.current, modifier)
}

@Composable
fun IlypBottomBar(selected: Int, onTabSelected: (Int) -> Unit, dark: Boolean, modifier: Modifier = Modifier) {
    val bg = if (dark) Color(0xFF1B2539) else Color.White
    val stroke = if (dark) Color(0xFF34405C) else Color(0xFFF0E3E5)
    Row(
        modifier
            .padding(horizontal = 24.dp, vertical = 12.dp)
            .shadow(18.dp, RoundedCornerShape(30.dp), ambientColor = Brand.Red.copy(alpha = 0.25f), spotColor = Brand.Red.copy(alpha = 0.25f))
            .clip(RoundedCornerShape(30.dp))
            .background(bg)
            .border(1.dp, stroke, RoundedCornerShape(30.dp))
            .padding(6.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Tab(Icons.Rounded.GridView, stringResource(R.string.ilyp_ui_nav_tools), selected == 0, dark) { onTabSelected(0) }
        Tab(Icons.Rounded.FolderOpen, stringResource(R.string.ilyp_ui_nav_files), selected == 1, dark) { onTabSelected(1) }
        Tab(Icons.Rounded.Tune, stringResource(R.string.ilyp_ui_nav_settings), selected == 2, dark) { onTabSelected(2) }
    }
}

@Composable
private fun Tab(icon: ImageVector, label: String, selected: Boolean, dark: Boolean, onClick: () -> Unit) {
    val ink by animateColorAsState(
        if (selected) Color.White else if (dark) Color(0xFFB3BACB) else Color(0xFF5B6274), label = "tabInk"
    )
    val padH by animateDpAsState(if (selected) 18.dp else 14.dp, label = "tabPad")
    Row(
        Modifier
            .clip(RoundedCornerShape(24.dp))
            .then(if (selected) Modifier.background(Brand.gradient) else Modifier)
            .semantics { this.selected = selected }
            .clickable(role = Role.Tab, onClick = onClick)
            .padding(horizontal = padH, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = if (selected) null else label, tint = ink, modifier = Modifier.size(22.dp))
        if (selected) {
            Spacer(Modifier.width(8.dp))
            Text(label, color = ink, fontWeight = FontWeight.Bold, fontSize = 14.sp)
        }
    }
}

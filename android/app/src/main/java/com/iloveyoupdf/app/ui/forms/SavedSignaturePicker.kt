package com.iloveyoupdf.app.ui.forms

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.ui.Brand
import com.iloveyoupdf.app.ui.sign.SavedSignature

/**
 * Pick one of the saved signatures (or none) for a form's signature field. Tiles are 56 dp tall,
 * selectable with TalkBack (name read out), on white so dark ink stays visible in dark mode.
 */
@Composable
internal fun SavedSignaturePicker(saved: List<SavedSignature>, chosenId: String?, onChoose: (String?) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            stringResource(if (saved.isEmpty()) R.string.ilyp_vault_forms_none else R.string.ilyp_vault_forms_pick),
            fontSize = 12.sp, color = scheme.onSurfaceVariant,
        )
        if (saved.isEmpty()) return@Column
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val noneLabel = stringResource(R.string.ilyp_vault_forms_no_signature)
            Tile(chosenId == null, noneLabel, { onChoose(null) }) {
                Text(noneLabel, fontSize = 12.sp, color = Brand.Navy)
            }
            saved.forEach { s ->
                Tile(chosenId == s.id, s.name, { onChoose(s.id) }) {
                    Image(s.image, null, Modifier.fillMaxSize(), contentScale = ContentScale.Fit)
                }
            }
        }
    }
}

@Composable
private fun Tile(selected: Boolean, label: String, onClick: () -> Unit, content: @Composable () -> Unit) {
    Box(
        Modifier.size(width = 104.dp, height = 56.dp).clip(RoundedCornerShape(12.dp)).background(Color.White)
            .border(if (selected) 2.dp else 1.dp, if (selected) Brand.Red else Brand.Navy.copy(alpha = 0.3f), RoundedCornerShape(12.dp))
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .semantics { contentDescription = label }
            .padding(8.dp),
        contentAlignment = Alignment.Center,
    ) { content() }
}

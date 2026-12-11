package com.iloveyoupdf.app.ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.chethan616.clearpdf.R
import com.iloveyoupdf.app.api.ApiSettings
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

/** Settings → the API base URL (default from BuildConfig.API_BASE_URL). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ApiSettingsScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val res = androidx.compose.ui.platform.LocalResources.current
    val scope = rememberCoroutineScope()
    var url by remember { mutableStateOf(ApiSettings.baseUrl(context)) }
    var message by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf(false) }
    val scheme = MaterialTheme.colorScheme
    Scaffold(
        containerColor = scheme.background,
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.ilyp_ui_api_settings), style = MaterialTheme.typography.titleLarge) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Rounded.ArrowBack, stringResource(R.string.ilyp_ui_back)) } },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = scheme.background),
            )
        },
    ) { pad ->
        Column(Modifier.padding(pad).padding(18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(stringResource(R.string.ilyp_ui_api_settings_desc), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
            OutlinedTextField(
                value = url, onValueChange = { url = it; message = null },
                label = { Text(stringResource(R.string.ilyp_ui_api_url)) },
                supportingText = { Text(stringResource(R.string.ilyp_ui_api_default, ApiSettings.defaultBaseUrl)) },
                singleLine = true, isError = error,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth(),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = {
                    error = !ApiSettings.setBaseUrl(context, url)
                    message = res.getString(if (error) R.string.ilyp_ui_api_invalid else R.string.ilyp_ui_api_saved)
                    if (!error) url = ApiSettings.baseUrl(context)
                }, shape = RoundedCornerShape(14.dp)) { Text(stringResource(R.string.ilyp_ui_api_save)) }
                OutlinedButton(onClick = {
                    ApiSettings.setBaseUrl(context, ""); url = ApiSettings.baseUrl(context); error = false
                    message = res.getString(R.string.ilyp_ui_api_saved)
                }, shape = RoundedCornerShape(14.dp)) { Text(stringResource(R.string.ilyp_ui_api_reset)) }
            }
            TextButton(onClick = {
                val base = ApiSettings.baseUrl(context)
                scope.launch {
                    val ok = withContext(Dispatchers.IO) {
                        runCatching {
                            (URL(base).openConnection() as HttpURLConnection).run {
                                connectTimeout = 8000; readTimeout = 8000; instanceFollowRedirects = false
                                responseCode.also { disconnect() } in 200..499
                            }
                        }.getOrDefault(false)
                    }
                    message = res.getString(if (ok) R.string.ilyp_ui_api_ok else R.string.ilyp_ui_api_fail)
                }
            }) { Text(stringResource(R.string.ilyp_ui_api_test)) }
            message?.let { Text(it, color = if (error) scheme.error else scheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium) }
        }
    }
}

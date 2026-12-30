@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
package lk.wellala.portal

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

@Composable
private fun Chips(label: String, options: List<String>, selected: String, pick: (String) -> Unit) {
    Column {
        Text(label)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            options.forEach { FilterChip(it == selected, { pick(it) }, label = { Text(it) }) }
        }
    }
}

@Composable
fun Register(s: UiState, vm: MainViewModel, back: () -> Unit) {
    BackHandler(onBack = back)
    val task = rememberTask()
    var lists by remember { mutableStateOf(emptyList<String>() to emptyList<String>()) }
    fun loadLists() = task.run({ vm.repo.lists() }) { lists = it }
    LaunchedEffect(Unit) { loadLists() }
    val labels = listOf("fullName" to "Full name", "nic" to "NIC number", "barcode" to "Barcode (8 digits)",
        "email" to "Email", "mobile" to "Mobile number", "whatsapp" to "WhatsApp number", "school" to "School")
    val values = remember { mutableStateMapOf<String, String>() }
    var password by remember { mutableStateOf("") }
    var again by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    fun value(key: String) = values[key].orEmpty().trim()

    fun submit() {
        val nic = value("nic").uppercase()
        val phone = Regex("\\+?\\d{9,12}")
        error = when {
            value("fullName").length < 3 -> "Enter your full name"
            !Regex("\\d{9}[VX]|\\d{12}").matches(nic) -> "Invalid NIC"
            !Regex("\\d{8}").matches(value("barcode")) -> "Enter your 8-digit barcode"
            "@" !in value("email") -> "Enter a valid email"
            !phone.matches(value("mobile").replace(" ", "")) || !phone.matches(value("whatsapp").replace(" ", "")) -> "Check the phone numbers"
            value("school").length < 2 -> "Enter your school"
            listOf("gender", "batch", "center", "payMethod").any { value(it).isEmpty() } -> "Choose gender, batch, center and payment method"
            password.length < 8 || password.none { it.isDigit() } || password.none { it.isLetter() } -> "Password needs 8+ characters with letters and numbers"
            password != again -> "Passwords do not match"
            else -> ""
        }
        if (error.isEmpty()) {
            val form = JSONObject()
            values.keys.forEach { form.put(it, value(it)) }
            vm.register(form.put("nic", nic), password)
        }
    }

    Box(Modifier.safeDrawingPadding()) {
        Page {
            item { Text("Create student account", style = MaterialTheme.typography.headlineSmall) }
            labels.forEach { (key, label) ->
                item { OutlinedTextField(values[key].orEmpty(), { values[key] = it }, Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true) }
            }
            item { Chips("Gender", listOf("Male", "Female", "Other"), value("gender")) { values["gender"] = it } }
            item { Chips("Batch", listOf("2027 A/L", "2028 A/L"), value("batch")) { values["batch"] = it } }
            item { Chips("Exam center", lists.first, values["center"].orEmpty()) { values["center"] = it } }
            item { Chips("How you pay", lists.second, values["payMethod"].orEmpty()) { values["payMethod"] = it } }
            if (task.message.isNotEmpty()) item { TextButton({ loadLists() }) { Text("Could not load lists. Try again") } }
            listOf(Triple("Password", password) { v: String -> password = v }, Triple("Confirm password", again) { v: String -> again = v })
                .forEach { (label, text, change) ->
                    item { OutlinedTextField(text, change, Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true,
                        visualTransformation = PasswordVisualTransformation()) }
                }
            item {
                Text(error.ifEmpty { s.message.orEmpty() }, color = MaterialTheme.colorScheme.error)
                Button({ submit() }, Modifier.fillMaxWidth(), enabled = !s.busy) { Text(if (s.busy) "Creating…" else "Create account") }
                TextButton(back) { Text("Back to login") }
            }
        }
    }
}

@Composable
fun Payments(repo: Repository, data: Data) {
    val context = LocalContext.current
    val task = rememberTask()
    var barcode by remember { mutableStateOf("") }
    var student by remember { mutableStateOf<JSONObject?>(null) }
    val months = remember {
        (-2..1).map { offset ->
            SimpleDateFormat("yyyy-MM", Locale.US).format(Calendar.getInstance().apply { set(Calendar.DAY_OF_MONTH, 1); add(Calendar.MONTH, offset) }.time)
        }
    }
    var month by remember { mutableStateOf(months[2]) }
    var cls by remember { mutableStateOf("") }
    var paid by remember { mutableStateOf<Boolean?>(null) }

    fun key(s: JSONObject) = s.optString("skey").ifEmpty { s.optString("nic") }.ifEmpty { s.getString("id") }
    fun status(s: JSONObject, m: String) {
        paid = null
        task.run({ repo.call("op" to "get", "col" to "payments", "id" to "${key(s)}_$m").optJSONObject("data") }) {
            paid = it != null && it.optBoolean("paid", true)
            it?.optString("cls")?.takeIf { c -> c.isNotEmpty() }?.let { c -> cls = c }
        }
    }
    fun find() {
        student = null
        task.run({
            val code = barcode.trim()
            repo.rows("students").firstOrNull { it.optString("barcode") == code }
                ?: repo.rows("pending").firstOrNull { it.optString("barcode") == code } ?: error("Barcode not found")
        }) { student = it; cls = ""; status(it, month) }
    }

    Page {
        item {
            OutlinedTextField(barcode, { barcode = it }, Modifier.fillMaxWidth(), label = { Text("Barcode") }, singleLine = true)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button({ find() }, enabled = !task.busy && barcode.isNotBlank()) { Text("Find") }
                OutlinedButton({
                    GmsBarcodeScanning.getClient(context).startScan()
                        .addOnSuccessListener { barcode = it.rawValue.orEmpty().trim(); find() }
                        .addOnFailureListener { task.message = "Scanner unavailable: ${it.message}" }
                }) { Text("Scan") }
            }
            Text(if (task.busy) "Please wait…" else task.message)
        }
        val s = student
        if (s != null) item {
            val batch = s.optString("batch").ifEmpty { "2027 A/L" }
            val classes = if (batch == "2028 A/L") listOf("Paper + Theory", "Paper Only")
                else listOf("Paper Only", "Theory + Paper", "Revision + Paper", "Revision + Theory + Paper")
            Info(s.optString("fullName"), "$batch  ${s.optString("center")}")
            Chips("Month", months, month) { if (!task.busy) { month = it; cls = ""; status(s, it) } }
            Chips("Class", classes, cls) { cls = it }
            Text(when (paid) { true -> "Paid for $month"; false -> "Not paid for $month"; null -> "Status not loaded" })
            Button({
                task.run({
                    val record = JSONObject().put("nic", key(s)).put("month", month).put("cls", cls).put("paid", true)
                        .put("name", s.optString("fullName")).put("barcode", s.optString("barcode")).put("center", s.optString("center"))
                        .put("batch", batch).put("by", data.me.optString("fullName")).put("at", System.currentTimeMillis())
                    repo.call("op" to "set", "col" to "payments", "id" to "${key(s)}_$month", "data" to record, "merge" to true)
                }) { paid = true }
            }, Modifier.fillMaxWidth(), enabled = !task.busy && cls.isNotEmpty() && paid == false) { Text("Mark as paid") }
        }
    }
}

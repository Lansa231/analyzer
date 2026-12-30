package lk.wellala.portal

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class UiState(val signedIn: Boolean, val busy: Boolean = false, val data: Data? = null, val message: String? = null)

class MainViewModel(app: Application) : AndroidViewModel(app) {
    val repo = Repository(app)
    private val _state = MutableStateFlow(UiState(repo.signedIn))
    val state = _state.asStateFlow()
    init { if (repo.signedIn) refresh() }

    private fun run(block: () -> Unit) {
        if (_state.value.busy) return
        _state.update { it.copy(busy = true, message = null) }
        viewModelScope.launch {
            runCatching { withContext(Dispatchers.IO) { block() } }
                .onFailure { e -> _state.update { it.copy(message = e.message ?: "Something went wrong") } }
            _state.update { it.copy(busy = false, signedIn = repo.signedIn) }
        }
    }
    private fun fetch() { val d = repo.load(); _state.update { it.copy(data = d) } }
    fun refresh() = run { fetch() }
    fun login(id: String, password: String) = run { repo.login(id.trim(), password); fetch() }
    fun reset(email: String) = run {
        require("@" in email) { "Type your email address first" }
        repo.resetPassword(email.trim())
        _state.update { it.copy(message = "Password reset email sent") }
    }
    fun register(form: org.json.JSONObject, password: String) = run { repo.register(form, password); fetch() }
    fun logout() { repo.logout(); _state.value = UiState(false) }
}
